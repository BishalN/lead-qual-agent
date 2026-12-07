import { LangfuseSpanProcessor } from "@langfuse/otel";
import { startActiveObservation, startObservation, propagateAttributes } from "@langfuse/tracing";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import type { TurnTrace } from "../orchestrator";

/**
 * Langfuse observability. Disabled unless LANGFUSE_PUBLIC_KEY and
 * LANGFUSE_SECRET_KEY are set; when disabled, every helper is a cheap
 * passthrough. Tracing must never break a turn: init is env-gated, span
 * operations are in-memory no-ops without a registered provider, and flush
 * errors are swallowed because the turn's response is already produced.
 *
 * What gets traced: every LLM call (judge, extract, draft, second opinion,
 * across the Meta/Cloudflare/Jev backends) as a generation with full prompt
 * and response, one root span per turn with the decision, scorecard and
 * guard results as metadata, grouped into sessions by the lead's
 * externalKey. No API keys or headers are ever recorded.
 */

export function tracingEnabled(): boolean {
  return Boolean(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY);
}

let processor: LangfuseSpanProcessor | null = null;

/** Called once from instrumentation.ts. */
export function registerLangfuse(): void {
  if (!tracingEnabled() || processor !== null) return;
  processor = new LangfuseSpanProcessor();
  new NodeTracerProvider({ spanProcessors: [processor] }).register();
}

/** Serverless functions freeze after the response; flush before returning. */
export async function flushTraces(): Promise<void> {
  if (processor === null) return;
  try {
    await processor.forceFlush();
  } catch {
    // Best-effort export; a failed flush must not fail the request.
  }
}

interface GenerationHandle {
  end(output: unknown, usage?: { input?: number; total?: number }): void;
  fail(error: unknown): void;
}

const NOOP_GENERATION: GenerationHandle = {
  end() {},
  fail() {},
};

/** Start a generation span for one LLM call. No-op when tracing is off. */
export function startGeneration(name: string, model: string, input: unknown): GenerationHandle {
  if (!tracingEnabled()) return NOOP_GENERATION;
  const gen = startObservation(name, { model, input }, { asType: "generation" });
  return {
    end(output, usage) {
      gen.update({ output, ...(usage !== undefined ? { usageDetails: usage } : {}) }).end();
    },
    fail(error) {
      gen.update({ level: "ERROR", statusMessage: String(error) }).end();
    },
  };
}

/** One root span per turn, with the decision/scorecard/guard outcome attached. */
export async function traceTurn<T extends TurnTrace>(
  input: { externalKey: string; channel: string; text: string },
  fn: () => Promise<T>,
): Promise<T> {
  if (!tracingEnabled()) return fn();
  return startActiveObservation("lead-turn", async (span) => {
    span.update({ input: { text: input.text, channel: input.channel } });
    return propagateAttributes(
      { sessionId: input.externalKey, metadata: { channel: input.channel } },
      async () => {
        const trace = await fn();
        span.update({
          output: {
            decision: trace.decision.kind,
            field: "field" in trace.decision ? trace.decision.field : null,
            reasons: trace.decision.reasons,
            phase: trace.phase,
            reply: trace.reply,
            replySource: trace.replySource ?? null,
          },
          metadata: {
            thresholdsVersion: trace.thresholdsVersion,
            secondOpinionUsed: trace.secondOpinionUsed,
            guardChecks: trace.guardChecks ?? null,
            rejectedDraft: trace.rejectedDraft ?? null,
            scorecard: trace.card,
            judgments: trace.judgments.map((j) => ({
              questionId: j.questionId,
              modelId: j.modelId,
              latencyMs: j.latencyMs,
            })),
          },
        });
        return trace;
      },
    );
  });
}
