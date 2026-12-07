import type { JudgmentId, MessageId } from "./ids";

/**
 * The scorecard owns what we know about a lead. One reducer writes it.
 * A field is either open or filled with a value plus the evidence quote and
 * the judgments that backed accepting it.
 */

export type BudgetBand = "under_floor" | "in_range" | "above_range";
export type TimelineBand = "within_30_days" | "one_to_three_months" | "later";
export type AuthorityBand = "decision_maker" | "shares_decision" | "influencer" | "no_role";
export type NeedFitLevel = 0 | 1 | 2 | 3; // none, partial, strong, exact

export type FieldState<V, B> =
  | { status: "open" }
  | {
      status: "filled";
      value: V;
      band: B;
      evidenceQuote: string;
      messageId: MessageId;
      judgmentId: JudgmentId;
    };

export type NeedFitState =
  | { status: "open" }
  | { status: "assessed"; level: NeedFitLevel; judgmentId: JudgmentId };

export interface Scorecard {
  budget: FieldState<string, BudgetBand>;
  timeline: FieldState<string, TimelineBand>;
  authority: FieldState<string, AuthorityBand>;
  contact: FieldState<string, "provided">;
  needFit: NeedFitState;
}

export const emptyScorecard = (): Scorecard => ({
  budget: { status: "open" },
  timeline: { status: "open" },
  authority: { status: "open" },
  contact: { status: "open" },
  needFit: { status: "open" },
});

export type ScorecardField = "budget" | "timeline" | "authority" | "contact";

/** Priority order for the next question to ask. */
export const FIELD_PRIORITY: readonly ScorecardField[] = ["budget", "timeline", "authority"];

export function missingFields(card: Scorecard): ScorecardField[] {
  return FIELD_PRIORITY.filter((f) => card[f].status === "open");
}

export function requiredFieldsFilled(card: Scorecard): boolean {
  return card.budget.status === "filled" && card.timeline.status === "filled" && card.authority.status === "filled";
}
