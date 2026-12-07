import {
  authorityFromWords,
  bandBudget,
  bandTimeline,
  parseBudgetAmount,
  type BusinessProfile,
} from "./business";
import type { AuthorityBand } from "./scorecard";
import { newJudgmentId, type JudgmentId, type MessageId } from "./ids";
import { choiceWinner, noulYes, type Judgment } from "./judgments";
import type { Scorecard } from "./scorecard";
import type { ThresholdSet } from "./thresholds";

/**
 * Extraction: values the LLM pulled from the lead's message, each with the
 * exact quote it came from. Code verifies every quote is a substring of the
 * message before any value touches the scorecard.
 */

export interface ExtractedValue {
  value: string;
  evidenceQuote: string;
}

export interface Extraction {
  budget: ExtractedValue | null;
  timeline: ExtractedValue | null;
  contact: ExtractedValue | null;
}

export const EMPTY_EXTRACTION: Extraction = { budget: null, timeline: null, contact: null };

export function normalizeForMatch(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The spec's hard rule: reject any value whose quote is not in the message. */
export function verifyEvidence(extraction: Extraction, messageText: string): Extraction {
  const haystack = normalizeForMatch(messageText);
  const check = (v: ExtractedValue | null): ExtractedValue | null => {
    if (v === null) return null;
    return haystack.includes(normalizeForMatch(v.evidenceQuote)) ? v : null;
  };
  return { budget: check(extraction.budget), timeline: check(extraction.timeline), contact: check(extraction.contact) };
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
const AUTHORITY_BANDS: readonly AuthorityBand[] = ["decision_maker", "shares_decision", "influencer", "no_role"];

function isAuthorityBand(x: string): x is AuthorityBand {
  return (AUTHORITY_BANDS as readonly string[]).includes(x);
}

export function reduceScorecard(input: ReduceInput): ReduceResult {
  const card: Scorecard = { ...input.card };
  const codeJudgmentIds: JudgmentId[] = [];
  const verified = verifyEvidence(input.extraction, input.messageText);
  const rejectedEvidence: string[] = [];
  for (const [field, before, after] of [
    ["budget", input.extraction.budget, verified.budget],
    ["timeline", input.extraction.timeline, verified.timeline],
    ["contact", input.extraction.contact, verified.contact],
  ] as const) {
    if (before !== null && after === null) rejectedEvidence.push(field);
  }

  const mintCodeJudgment = (): JudgmentId => {
    const id = newJudgmentId();
    codeJudgmentIds.push(id);
    return id;
  };

  if (card.budget.status === "open" && verified.budget !== null) {
    const amount = parseBudgetAmount(verified.budget.value);
    if (amount !== null && gateAccepts(input.judgments, "budget_band", "budget_stated", input.thresholds)) {
      card.budget = {
        status: "filled",
        value: verified.budget.value,
        band: bandBudget(amount, input.business),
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
        band: bandTimeline(verified.timeline.value, input.now),
        evidenceQuote: verified.timeline.evidenceQuote,
        messageId: input.messageId,
        judgmentId: mintCodeJudgment(),
      };
    }
  }

  if (card.authority.status === "open") {
    const authorityJ = input.judgments.find((j) => j.questionId === "authority");
    if (authorityJ !== undefined) {
      const winner = choiceWinner(authorityJ);
      if (winner.option !== "not_stated" && winner.probability >= input.thresholds.gates.acceptField.cutoff && isAuthorityBand(winner.option)) {
        card.authority = {
          status: "filled",
          value: winner.option,
          band: winner.option,
          evidenceQuote: "",
          messageId: input.messageId,
          judgmentId: authorityJ.id,
        };
      } else {
        // Code fallback: role words in the raw text.
        const fromWords = authorityFromWords(input.messageText);
        if (fromWords !== null) {
          card.authority = {
            status: "filled",
            value: fromWords,
            band: fromWords,
            evidenceQuote: "",
            messageId: input.messageId,
            judgmentId: mintCodeJudgment(),
          };
        }
      }
    }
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
