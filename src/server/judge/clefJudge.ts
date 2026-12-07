import { newJudgmentId } from "../../core/ids";
import { summarize, type Judgment } from "../../core/judgments";
import { hashState, shuffled, type Judge, type JudgeRequest } from "../../core/judge-port";
import type { QuestionDef } from "../../core/questions";
import { z } from "zod";
import { createMockJudge } from "./mockJudge";
import { startGeneration } from "../trace/langfuse";

/**
 * Clef judge: Cloudflare Workers AI decision models (clef-flash) behind the
 * same Judge port. Same typed-question wire contract as the Jev judge,
 * different endpoint and auth. Cloudflare wraps the payload in
 * { success, result: { answers, usage } } and answer objects omit the "type"
 * discriminator the TypeSafe API sends, so parsing infers it from the keys.
 *
 * The free tier caps at 10k neurons/day; on any error (cap, network, bad
 * payload) this judge falls back to the deterministic mock for the turn so
 * the public demo never hard-fails. Fallback judgments carry the mock's
 * modelId, so the ledger shows which backend answered.
 */

const AnswerSchema = z.object({
  noul: z.number().optional(),
  choice: z.string().optional(),
  score: z.number().optional(),
  confidence: z.number().optional(),
  probabilities: z.union([z.record(z.string(), z.number()), z.array(z.number())]).optional(),
});

const ResponseSchema = z.object({
  success: z.boolean().optional(),
  result: z.object({
    answers: z.record(z.string(), AnswerSchema),
    usage: z.object({ input_tokens: z.number(), output_tokens: z.number().optional() }).partial().optional(),
  }),
});

function buildQuestion(q: QuestionDef, seed: number): { wire: Record<string, unknown>; unshuffle: Map<string, string> | null } {
  if (q.kind === "noul") {
    return {
      wire: {
        type: "noul",
        instructions: `${q.instructions}\nInclude: ${q.include.join("; ")}\nExclude: ${q.exclude.join("; ")}`,
      },
      unshuffle: null,
    };
  }
  if (q.kind === "choice") {
    const order = shuffled(q.options, seed);
    const unshuffle = new Map<string, string>();
    const criteria: Record<string, string> = {};
    order.forEach((opt, i) => {
      const wireKey = `option_${i + 1}`;
      unshuffle.set(wireKey, opt.id);
      criteria[wireKey] = `${opt.id}: ${opt.description}`;
    });
    return { wire: { type: "choice", instructions: q.instructions, criteria }, unshuffle };
  }
  return {
    wire: {
      type: "score",
      instructions: q.instructions,
      criteria: q.levels.map((l) => `${l.label}: ${l.description}`),
    },
    unshuffle: null,
  };
}

export function createClefJudge(input: { accountId: string; apiToken: string; model: string }): Judge {
  const fallback = createMockJudge();
  const modelId = `clef:${input.model}`;
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${input.accountId}/ai/run/@cf/cloudflare/${input.model}`;

  async function askClef(request: JudgeRequest): Promise<Judgment[]> {
    const started = Date.now();
    const questions: Record<string, Record<string, unknown>> = {};
    const unshuffles = new Map<string, Map<string, string> | null>();
    for (const q of request.questions) {
      const { wire, unshuffle } = buildQuestion(q, request.seed);
      questions[q.id] = wire;
      unshuffles.set(q.id, unshuffle);
    }
    const gen = startGeneration("judge-questions", modelId, {
      state: { lead_message: request.state.leadText, pending_assistant_question: request.state.pendingQuestion ?? "none" },
      questionIds: request.questions.map((q) => q.id),
    });
    let res: Response;
    try {
      res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: input.model,
        state: {
          lead_message: request.state.leadText,
          recent_thread: request.state.recentMessages.map((m) => `${m.sender}: ${m.text}`),
          pending_assistant_question: request.state.pendingQuestion ?? "none",
          rubric: request.state.rubric,
        },
        questions,
      }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Cloudflare AI ${res.status}: ${body.slice(0, 300)}`);
      }
    } catch (error) {
      gen.fail(error);
      throw error;
    }
    const parsed = ResponseSchema.parse(await res.json());
    const latencyMs = Date.now() - started;
    const stateHash = hashState(request.state);
    const inputTokens = parsed.result.usage?.input_tokens ?? 0;
    gen.end(parsed.result, { input: inputTokens });
    const judgments: Judgment[] = [];
    for (const q of request.questions) {
      const a = parsed.result.answers[q.id];
      if (a === undefined) continue;
      if (q.kind === "noul" && a.noul !== undefined) {
        judgments.push(base(q, modelId, stateHash, request.seed, { kind: "noul", yes: a.noul }, latencyMs, inputTokens));
      } else if (q.kind === "choice" && a.probabilities !== undefined && !Array.isArray(a.probabilities)) {
        const unshuffle = unshuffles.get(q.id) ?? null;
        const probabilities: Record<string, number> = {};
        for (const [wireKey, p] of Object.entries(a.probabilities)) {
          probabilities[unshuffle?.get(wireKey) ?? wireKey] = p;
        }
        judgments.push(base(q, modelId, stateHash, request.seed, { kind: "choice", probabilities }, latencyMs, inputTokens));
      } else if (q.kind === "score" && a.probabilities !== undefined) {
        const probabilities: Record<string, number> = {};
        if (Array.isArray(a.probabilities)) {
          a.probabilities.forEach((p, i) => {
            probabilities[String(i)] = p;
          });
        } else {
          for (const [k, p] of Object.entries(a.probabilities)) probabilities[k] = p;
        }
        judgments.push(base(q, modelId, stateHash, request.seed, { kind: "score", probabilities }, latencyMs, inputTokens));
      }
    }
    return judgments;
  }

  return {
    modelId,
    async ask(request: JudgeRequest): Promise<Judgment[]> {
      try {
        const judgments = await askClef(request);
        if (judgments.length === 0) throw new Error("clef returned no usable answers");
        return judgments;
      } catch (err) {
        console.warn(`clef judge failed, falling back to mock: ${err instanceof Error ? err.message : String(err)}`);
        return fallback.ask(request);
      }
    },
  };
}

function base(
  q: QuestionDef,
  modelId: string,
  stateHash: string,
  seed: number,
  answer: Judgment["answer"],
  latencyMs: number,
  inputTokens: number,
): Judgment {
  const { topProbability, margin } = summarize(answer);
  return {
    id: newJudgmentId(),
    questionId: q.id,
    questionVersion: q.version,
    modelId,
    stateHash,
    optionOrderSeed: seed,
    answer,
    topProbability,
    margin,
    latencyMs,
    inputTokens,
    at: new Date().toISOString(),
  };
}
