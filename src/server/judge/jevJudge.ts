import { newJudgmentId } from "../../core/ids";
import { summarize, type Judgment } from "../../core/judgments";
import { hashState, shuffled, type Judge, type JudgeRequest } from "../../core/judge-port";
import type { ChoiceQuestion, QuestionDef, ScoreQuestion } from "../../core/questions";
import { z } from "zod";
import { startGeneration } from "../trace/langfuse";

/**
 * Jev (TypeSafe System One) judge. One POST to /v1/systemone with the state
 * and every question; answers come back typed with probabilities.
 * Choice options are shuffled per request with a recorded seed (documented
 * order bias), and the probabilities are unshuffled before returning.
 */

const AnswerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("noul"), noul: z.number() }),
  z.object({
    type: z.literal("choice"),
    choice: z.string(),
    confidence: z.number().optional(),
    probabilities: z.record(z.string(), z.number()),
  }),
  z.object({
    type: z.literal("score"),
    score: z.number(),
    confidence: z.number().optional(),
    probabilities: z.union([z.array(z.number()), z.record(z.string(), z.number())]),
  }),
]);

const ResponseSchema = z.object({
  model: z.string(),
  answers: z.record(z.string(), AnswerSchema),
  usage: z.object({ input_tokens: z.number(), output_tokens: z.number().optional() }),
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
  const score: ScoreQuestion = q;
  return {
    wire: {
      type: "score",
      instructions: q.instructions,
      criteria: score.levels.map((l) => `${l.label}: ${l.description}`),
    },
    unshuffle: null,
  };
}

export function createJevJudge(input: { apiKey: string; model: string }): Judge {
  return {
    modelId: input.model,
    async ask(request: JudgeRequest): Promise<Judgment[]> {
      const started = Date.now();
      const questions: Record<string, Record<string, unknown>> = {};
      const unshuffles = new Map<string, Map<string, string> | null>();
      for (const q of request.questions) {
        const { wire, unshuffle } = buildQuestion(q, request.seed);
        questions[q.id] = wire;
        unshuffles.set(q.id, unshuffle);
      }
      const gen = startGeneration("judge-questions", input.model, {
        state: { lead_message: request.state.leadText, pending_assistant_question: request.state.pendingQuestion ?? "none" },
        questionIds: request.questions.map((q) => q.id),
      });
      let parsed: z.infer<typeof ResponseSchema>;
      try {
        const res = await fetch("https://api.typesafe.ai/v1/systemone", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${input.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ model: input.model, state: stateToWire(request), questions }),
        });
        if (!res.ok) {
          const body = await res.text();
          throw new Error(`TypeSafe API ${res.status}: ${body.slice(0, 300)}`);
        }
        parsed = ResponseSchema.parse(await res.json());
      } catch (error) {
        gen.fail(error);
        throw error;
      }
      const latencyMs = Date.now() - started;
      const stateHash = hashState(request.state);
      gen.end(parsed.answers, { input: parsed.usage.input_tokens });
      const judgments: Judgment[] = [];
      for (const q of request.questions) {
        const answer = parsed.answers[q.id];
        if (answer === undefined) continue;
        if (q.kind === "noul" && answer.type === "noul") {
          const a = { kind: "noul" as const, yes: answer.noul };
          judgments.push(baseJudgment(q, input.model, stateHash, request.seed, a, latencyMs, parsed.usage.input_tokens));
        } else if (q.kind === "choice" && answer.type === "choice") {
          const unshuffle = unshuffles.get(q.id) ?? null;
          const probabilities: Record<string, number> = {};
          for (const [wireKey, p] of Object.entries(answer.probabilities)) {
            const original = unshuffle?.get(wireKey) ?? wireKey;
            probabilities[original] = p;
          }
          const a = { kind: "choice" as const, probabilities };
          judgments.push(baseJudgment(q, input.model, stateHash, request.seed, a, latencyMs, parsed.usage.input_tokens));
        } else if (q.kind === "score" && answer.type === "score") {
          const raw = answer.probabilities;
          const probabilities: Record<string, number> = {};
          if (Array.isArray(raw)) {
            raw.forEach((p, i) => {
              probabilities[String(i)] = p;
            });
          } else {
            for (const [k, p] of Object.entries(raw)) probabilities[k] = p;
          }
          const a = { kind: "score" as const, probabilities };
          judgments.push(baseJudgment(q, input.model, stateHash, request.seed, a, latencyMs, parsed.usage.input_tokens));
        }
      }
      return judgments;
    },
  };
}

function stateToWire(request: JudgeRequest): Record<string, unknown> {
  const s = request.state;
  return {
    lead_message: s.leadText,
    recent_thread: s.recentMessages.map((m) => `${m.sender}: ${m.text}`),
    pending_assistant_question: s.pendingQuestion ?? "none",
    rubric: s.rubric,
  };
}

function baseJudgment(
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

export type { ChoiceQuestion };
