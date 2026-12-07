import { newJudgmentId } from "../../core/ids";
import { summarize, type Judgment } from "../../core/judgments";
import { hashState, type Judge, type JudgeRequest } from "../../core/judge-port";
import type { QuestionDef } from "../../core/questions";
import { z } from "zod";
import { extractJson, type LlamaClient } from "../llm/llama";

/**
 * LLM judge: a general-purpose LLM answering the same typed questions behind
 * the same port. This is the spec's baseline judge (and the second opinion):
 * its probabilities are model-stated and uncalibrated, which is exactly what
 * the eval bake-off measures.
 */

const AnswerObject = z.object({
  answers: z.record(
    z.string(),
    z.object({
      probabilities: z.record(z.string(), z.number()),
    }),
  ),
});

function promptFor(request: JudgeRequest): string {
  const s = request.state;
  const thread = s.recentMessages.map((m) => `${m.sender}: ${m.text}`).join("\n");
  const questionBlocks = request.questions
    .map((q) => {
      if (q.kind === "noul") {
        return `Question "${q.id}" (yes/no): ${q.instructions}\nInclude: ${q.include.join("; ")}\nExclude: ${q.exclude.join("; ")}\nAnswer with probabilities {"yes": p, "no": 1-p}.`;
      }
      if (q.kind === "choice") {
        const opts = q.options.map((o) => `- ${o.id}: ${o.description}`).join("\n");
        return `Question "${q.id}" (pick one):\n${q.instructions}\nOptions:\n${opts}\nAnswer with a probability for every option id, summing to 1.`;
      }
      const levels = q.levels.map((l) => `- ${l.value} (${l.label}): ${l.description}`).join("\n");
      return `Question "${q.id}" (rate on levels):\n${q.instructions}\nLevels:\n${levels}\nAnswer with a probability for every level value, summing to 1.`;
    })
    .join("\n\n");
  return [
    "You are a careful judge in a lead-qualification system. Judge only what the text supports.",
    "Reply with ONE JSON object of the shape {\"answers\": {\"<question_id>\": {\"probabilities\": {...}}}}, one entry per question. No prose.",
    "",
    `Rubric: ${s.rubric}`,
    `Pending assistant question: ${s.pendingQuestion ?? "none"}`,
    "",
    "Recent thread:",
    thread,
    "",
    `Lead's latest message: ${s.leadText}`,
    "",
    questionBlocks,
  ].join("\n");
}

export function createLlmJudge(input: { client: LlamaClient; modelId: string }): Judge {
  return {
    modelId: `llm-judge:${input.modelId}`,
    async ask(request: JudgeRequest): Promise<Judgment[]> {
      const started = Date.now();
      const prompt = promptFor(request);
      const run = () => input.client.chat({ messages: [{ role: "user", content: prompt }], traceName: "judge-questions" });
      let parsed: z.infer<typeof AnswerObject>;
      let inputTokens = 0;
      try {
        const r = await run();
        inputTokens += r.inputTokens;
        parsed = AnswerObject.parse(extractJson(r.text));
      } catch {
        const r = await run();
        inputTokens += r.inputTokens;
        parsed = AnswerObject.parse(extractJson(r.text));
      }
      const latencyMs = Date.now() - started;
      const stateHash = hashState(request.state);
      const judgments: Judgment[] = [];
      for (const q of request.questions) {
        const a = parsed.answers[q.id];
        if (a === undefined) continue;
        const answer = toAnswer(q, a.probabilities);
        if (answer === null) continue;
        const { topProbability, margin } = summarize(answer);
        judgments.push({
          id: newJudgmentId(),
          questionId: q.id,
          questionVersion: q.version,
          modelId: `llm-judge:${input.modelId}`,
          stateHash,
          optionOrderSeed: request.seed,
          answer,
          topProbability,
          margin,
          latencyMs,
          inputTokens,
          at: new Date().toISOString(),
        });
      }
      return judgments;
    },
  };
}

function toAnswer(q: QuestionDef, probs: Record<string, number>): Judgment["answer"] | null {
  if (q.kind === "noul") {
    const yes = probs["yes"];
    if (yes === undefined) return null;
    return { kind: "noul", yes: clamp01(yes) };
  }
  if (q.kind === "choice") {
    const out: Record<string, number> = {};
    for (const o of q.options) {
      const p = probs[o.id];
      if (p === undefined) return null;
      out[o.id] = clamp01(p);
    }
    return { kind: "choice", probabilities: normalize(out) };
  }
  const out: Record<string, number> = {};
  for (const l of q.levels) {
    const p = probs[String(l.value)];
    if (p === undefined) return null;
    out[String(l.value)] = clamp01(p);
  }
  return { kind: "score", probabilities: normalize(out) };
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function normalize(probs: Record<string, number>): Record<string, number> {
  const total = Object.values(probs).reduce((a, b) => a + b, 0);
  if (total <= 0) return probs;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(probs)) out[k] = v / total;
  return out;
}
