import type { JudgmentId } from "./ids";

/**
 * One stored judgment: the replay and cost ledger unit. Every judgment keeps
 * its question version, model id, state hash and option-order seed so any past
 * decision can be replayed under a new policy or model.
 */

export type JudgmentAnswer =
  | { kind: "noul"; yes: number }
  | { kind: "choice"; probabilities: Record<string, number> }
  | { kind: "score"; probabilities: Record<string, number> };

export interface Judgment {
  id: JudgmentId;
  questionId: string;
  questionVersion: number;
  modelId: string;
  stateHash: string;
  optionOrderSeed: number;
  answer: JudgmentAnswer;
  /** Probability of the winning option (for noul: max(yes, 1-yes)). */
  topProbability: number;
  /** Gap between the top two options. */
  margin: number;
  latencyMs: number;
  inputTokens: number;
  at: string;
}

export function noulYes(j: Judgment): number {
  if (j.answer.kind !== "noul") throw new Error(`judgment ${j.questionId} is not a noul`);
  return j.answer.yes;
}

export function choiceWinner(j: Judgment): { option: string; probability: number } {
  if (j.answer.kind !== "choice") throw new Error(`judgment ${j.questionId} is not a choice`);
  const entries = Object.entries(j.answer.probabilities);
  entries.sort((a, b) => b[1] - a[1]);
  const top = entries[0];
  if (!top) throw new Error(`judgment ${j.questionId} has no options`);
  return { option: top[0], probability: top[1] };
}

export function scoreExpectation(j: Judgment): number {
  if (j.answer.kind !== "score") throw new Error(`judgment ${j.questionId} is not a score`);
  let total = 0;
  let mass = 0;
  for (const [value, p] of Object.entries(j.answer.probabilities)) {
    total += Number(value) * p;
    mass += p;
  }
  return mass > 0 ? total / mass : 0;
}

export function summarize(answer: JudgmentAnswer): { topProbability: number; margin: number } {
  let probs: number[];
  if (answer.kind === "noul") {
    probs = [answer.yes, 1 - answer.yes];
  } else {
    probs = Object.values(answer.probabilities);
  }
  probs.sort((a, b) => b - a);
  const top = probs[0] ?? 0;
  const second = probs[1] ?? 0;
  return { topProbability: top, margin: top - second };
}
