import { createHash } from "node:crypto";
import type { QuestionDef } from "./questions";

/**
 * The Judge state: built per question group. Lead text sits in its own key,
 * separate from criteria, so adversarial text has no path to an action.
 */
export interface JudgeState {
  leadText: string;
  recentMessages: readonly { sender: "lead" | "agent" | "human"; text: string }[];
  pendingQuestion: string | null;
  rubric: string;
}

export function hashState(state: JudgeState): string {
  return createHash("sha256").update(JSON.stringify(state)).digest("hex").slice(0, 16);
}

export interface JudgeRequest {
  state: JudgeState;
  questions: readonly QuestionDef[];
  /** Seed for per-request option shuffling (order-bias mitigation). */
  seed: number;
}

import type { Judgment } from "./judgments";

export interface Judge {
  readonly modelId: string;
  ask(request: JudgeRequest): Promise<Judgment[]>;
}

/** Deterministic shuffle with a recorded seed, so evals can permute on purpose. */
export function shuffled<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let s = seed >>> 0;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const a = out[i];
    const b = out[j];
    if (a !== undefined && b !== undefined) {
      out[i] = b;
      out[j] = a;
    }
  }
  return out;
}
