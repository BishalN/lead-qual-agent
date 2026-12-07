import { newJudgmentId, newMessageId, type JudgmentId } from "@/core/ids";
import type { Judgment } from "@/core/judgments";
import { summarize } from "@/core/judgments";
import { QUALIFICATION_QUESTIONS } from "@/core/questions";

export function noulJudgment(questionId: string, yes: number): Judgment {
  return makeJudgment(questionId, { kind: "noul", yes });
}

export function choiceJudgment(questionId: string, probabilities: Record<string, number>): Judgment {
  return makeJudgment(questionId, { kind: "choice", probabilities });
}

export function scoreJudgment(questionId: string, probabilities: Record<string, number>): Judgment {
  return makeJudgment(questionId, { kind: "score", probabilities });
}

function makeJudgment(questionId: string, answer: Judgment["answer"]): Judgment {
  const def = QUALIFICATION_QUESTIONS.find((q) => q.id === questionId);
  const { topProbability, margin } = summarize(answer);
  return {
    id: newJudgmentId(),
    questionId,
    questionVersion: def?.version ?? 1,
    modelId: "test-fixture",
    stateHash: "test",
    optionOrderSeed: 1,
    answer,
    topProbability,
    margin,
    latencyMs: 0,
    inputTokens: 0,
    at: new Date(0).toISOString(),
  };
}

export function judgmentId(): JudgmentId {
  return newJudgmentId();
}

export function messageId() {
  return newMessageId();
}
