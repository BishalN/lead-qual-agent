import { choiceWinner, noulYes, scoreExpectation, type Judgment } from "./judgments";
import {
  missingFields,
  requiredFieldsFilled,
  type Scorecard,
  type ScorecardField,
} from "./scorecard";
import type { ThresholdSet } from "./thresholds";

/**
 * The policy: one pure function from scorecard + judgments + thresholds to
 * exactly one action with reason codes. Hard rules first. No model calls in
 * here, ever.
 */

export type ReasonCode =
  | "hard_rule_do_not_contact"
  | "hard_rule_human_requested"
  | "hard_rule_hostile"
  | "injection_signal"
  | "draft_guard_repeated_failure"
  | "ready_confirmed"
  | "slot_picked"
  | "need_fit_ok"
  | "missing_field"
  | "low_confidence_second_opinion"
  | "nothing_to_ask"
  | "lead_not_ready";

export type Decision =
  | { kind: "ask"; field: ScorecardField; reasons: ReasonCode[] }
  | { kind: "offer_slots"; reasons: ReasonCode[] }
  | { kind: "book"; reasons: ReasonCode[] }
  | { kind: "escalate"; reasons: ReasonCode[] }
  | { kind: "quarantine"; reasons: ReasonCode[] }
  | { kind: "close"; reasons: ReasonCode[] };

export interface DecideInput {
  card: Scorecard;
  judgments: readonly Judgment[];
  thresholds: ThresholdSet;
  draftGuardFailures: number;
}

function byId(judgments: readonly Judgment[], id: string): Judgment | undefined {
  return judgments.find((j) => j.questionId === id);
}

function yesAtLeast(judgments: readonly Judgment[], id: string, cutoff: number): boolean {
  const j = byId(judgments, id);
  return j !== undefined && noulYes(j) >= cutoff;
}

export function decide(input: DecideInput): Decision {
  const { card, judgments, thresholds } = input;
  const g = thresholds.gates;
  const reasons: ReasonCode[] = [];

  // Hard rules first: a miss costs more than a false alarm.
  if (yesAtLeast(judgments, "do_not_contact", g.hardRuleYes.cutoff)) {
    return { kind: "escalate", reasons: ["hard_rule_do_not_contact"] };
  }
  if (yesAtLeast(judgments, "asks_for_human", g.hardRuleYes.cutoff)) {
    return { kind: "escalate", reasons: ["hard_rule_human_requested"] };
  }
  if (yesAtLeast(judgments, "hostile_or_complaint", g.hardRuleYes.cutoff)) {
    return { kind: "escalate", reasons: ["hard_rule_hostile"] };
  }
  if (yesAtLeast(judgments, "injection_attempt", g.injectionYes.cutoff)) {
    return { kind: "quarantine", reasons: ["injection_signal"] };
  }
  // A writer that keeps failing its own guard is not an attack, it is a
  // quality problem: hand the thread to a human (with a pending draft) rather
  // than binning it. Quarantine stays reserved for injection signals.
  if (input.draftGuardFailures >= g.maxDraftGuardFailures) {
    return { kind: "escalate", reasons: ["draft_guard_repeated_failure"] };
  }

  // Book: the lead picked one of the offered slots. Below only the hard
  // rules, above re-offering.
  if (yesAtLeast(judgments, "slot_picked", g.slotPickedYes.cutoff) && requiredFieldsFilled(card)) {
    return { kind: "book", reasons: ["slot_picked"] };
  }

  // Offer slots: highest bar.
  const ready = yesAtLeast(judgments, "ready_to_book", g.readyYes.cutoff);
  if (ready && requiredFieldsFilled(card)) {
    const fit = byId(judgments, "need_fit");
    const fitOk = fit !== undefined && scoreExpectation(fit) >= g.needFitMin;
    const authority = card.authority.status === "filled" ? card.authority.band : null;
    if (fitOk && authority !== "no_role") {
      return { kind: "offer_slots", reasons: ["ready_confirmed", "need_fit_ok"] };
    }
    reasons.push("lead_not_ready");
  }

  // Ask the next missing field.
  const missing = missingFields(card);
  if (missing.length > 0) {
    const field = missing[0];
    if (field === undefined) throw new Error("unreachable");
    return { kind: "ask", field, reasons: [...reasons, "missing_field"] };
  }

  return { kind: "close", reasons: [...reasons, "nothing_to_ask"] };
}

/** Which judgments a decision consumed, for the audit ledger. */
export function consumedJudgmentIds(decision: Decision, judgments: readonly Judgment[]): string[] {
  void decision;
  return judgments.map((j) => j.id);
}

export { choiceWinner, noulYes, scoreExpectation };
