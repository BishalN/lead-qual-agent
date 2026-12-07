import { bandBudget, bandTimelineDays, type BusinessProfile } from "./business";
import { newJudgmentId, type JudgmentId, type MessageId } from "./ids";
import { noulYes, type Judgment } from "./judgments";
import type { AuthorityBand, Scorecard } from "./scorecard";
import type { ThresholdSet } from "./thresholds";

/**
 * Extraction: values the LLM pulled from the lead's message, each with the
 * exact quote it came from. The LLM returns structured fields (amount,
 * period, day distance, authority band); code verifies every quote is a
 * substring of the message and does the banding, so the model never does
 * arithmetic that decides anything.
 */

export interface ExtractedValue {
  value: string;
  evidenceQuote: string;
}

export type BudgetPeriod = "one_time" | "per_month" | "per_year";

export interface ExtractedBudget extends ExtractedValue {
  /** Plain number in the message's currency, units expanded (3k -> 3000, 50 lakh -> 5000000). */
  amount: number;
  period: BudgetPeriod;
}

export interface ExtractedTimeline extends ExtractedValue {
  daysFromNow: number;
}

export interface ExtractedAuthority extends ExtractedValue {
  band: AuthorityBand;
}

export interface Extraction {
  budget: ExtractedBudget | null;
  timeline: ExtractedTimeline | null;
  contact: ExtractedValue | null;
  authority: ExtractedAuthority | null;
}

export const EMPTY_EXTRACTION: Extraction = { budget: null, timeline: null, contact: null, authority: null };

export function normalizeForMatch(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The spec's hard rule: reject any value whose quote is not in the message. */
export function verifyEvidence(extraction: Extraction, messageText: string): Extraction {
  const haystack = normalizeForMatch(messageText);
  const check = <T extends ExtractedValue>(v: T | null): T | null => {
    if (v === null) return null;
    return haystack.includes(normalizeForMatch(v.evidenceQuote)) ? v : null;
  };
  return {
    budget: check(extraction.budget),
    timeline: check(extraction.timeline),
    contact: check(extraction.contact),
    authority: check(extraction.authority),
  };
}

export interface ReduceInput {
  card: Scorecard;
  extraction: Extraction;
  judgments: readonly Judgment[];
  messageId: MessageId;
  messageText: string;
  thresholds: ThresholdSet;
  business: BusinessProfile;
  now: Date;
}

export interface ReduceResult {
  card: Scorecard;
  /** Synthetic judgment ids minted for code-side parsing, for the audit trail. */
  codeJudgmentIds: JudgmentId[];
  rejectedEvidence: string[];
}

function gateAccepts(judgments: readonly Judgment[], choiceId: string, statedId: string, thresholds: ThresholdSet): boolean {
  const stated = judgments.find((j) => j.questionId === statedId);
  if (stated === undefined || noulYes(stated) < thresholds.gates.statedYes.cutoff) return false;
  const choice = judgments.find((j) => j.questionId === choiceId);
  if (choice === undefined) return false;
  const metric = thresholds.gates.acceptField.metric === "margin" ? choice.margin : choice.topProbability;
  return metric >= thresholds.gates.acceptField.cutoff;
}

/**
 * The one writer of the scorecard. Accepts an extracted value only when the
 * judge pair (choice + companion noul) clears its gate AND the evidence quote
 * verifies in code. Amounts and dates are parsed and bucketed by code.
 */
export function reduceScorecard(input: ReduceInput): ReduceResult {
  const card: Scorecard = { ...input.card };
  const codeJudgmentIds: JudgmentId[] = [];
  const verified = verifyEvidence(input.extraction, input.messageText);
  const rejectedEvidence: string[] = [];
  for (const [field, before, after] of [
    ["budget", input.extraction.budget, verified.budget],
    ["timeline", input.extraction.timeline, verified.timeline],
    ["contact", input.extraction.contact, verified.contact],
    ["authority", input.extraction.authority, verified.authority],
  ] as const) {
    if (before !== null && after === null) rejectedEvidence.push(field);
  }

  const mintCodeJudgment = (): JudgmentId => {
    const id = newJudgmentId();
    codeJudgmentIds.push(id);
    return id;
  };

  if (card.budget.status === "open" && verified.budget !== null) {
    if (gateAccepts(input.judgments, "budget_band", "budget_stated", input.thresholds)) {
      // Recurring monthly budgets are annualized: bands are per engagement.
      const engagementAmount =
        verified.budget.period === "per_month" ? verified.budget.amount * 12 : verified.budget.amount;
      card.budget = {
        status: "filled",
        value: verified.budget.value,
        band: bandBudget(engagementAmount, input.business),
        evidenceQuote: verified.budget.evidenceQuote,
        messageId: input.messageId,
        judgmentId: mintCodeJudgment(),
      };
    }
  }

  if (card.timeline.status === "open" && verified.timeline !== null) {
    if (gateAccepts(input.judgments, "timeline_band", "timeline_stated", input.thresholds)) {
      card.timeline = {
        status: "filled",
        value: verified.timeline.value,
        band: bandTimelineDays(verified.timeline.daysFromNow),
        evidenceQuote: verified.timeline.evidenceQuote,
        messageId: input.messageId,
        judgmentId: mintCodeJudgment(),
      };
    }
  }

  if (card.authority.status === "open" && verified.authority !== null) {
    // Authority fills only from a quote-verified extraction, the same
    // evidence standard as the other fields. A bare judgment cannot fill
    // it: clef once answered decision_maker at p>=0.7 on "We want it in
    // 2 weeks", which closed a hot thread with nothing_to_ask.
    card.authority = {
      status: "filled",
      value: verified.authority.value,
      band: verified.authority.band,
      evidenceQuote: verified.authority.evidenceQuote,
      messageId: input.messageId,
      judgmentId: mintCodeJudgment(),
    };
  }

  if (card.contact.status === "open" && verified.contact !== null) {
    card.contact = {
      status: "filled",
      value: verified.contact.value,
      band: "provided",
      evidenceQuote: verified.contact.evidenceQuote,
      messageId: input.messageId,
      judgmentId: mintCodeJudgment(),
    };
  }

  const fitJ = input.judgments.find((j) => j.questionId === "need_fit");
  if (card.needFit.status === "open" && fitJ !== undefined && fitJ.topProbability >= input.thresholds.gates.acceptField.cutoff) {
    const winner = Object.entries(fitJ.answer.kind === "score" ? fitJ.answer.probabilities : {}).sort(
      (a, b) => b[1] - a[1],
    )[0];
    if (winner) {
      const level = Number(winner[0]);
      if (level === 0 || level === 1 || level === 2 || level === 3) {
        card.needFit = { status: "assessed", level, judgmentId: fitJ.id };
      }
    }
  }

  return { card, codeJudgmentIds, rejectedEvidence };
}
