import type { BusinessProfile } from "../../core/business";
import type { Extraction } from "../../core/reduce";
import type { ScorecardField } from "../../core/scorecard";

/**
 * The Writer owns words: extraction of values with evidence quotes, and
 * drafting replies. It never picks the next action.
 */

export interface DraftInput {
  intent: "ask" | "offer_slots" | "booked" | "acknowledge" | "handoff_note" | "close";
  field?: ScorecardField;
  slots?: readonly string[];
  recentMessages: readonly { sender: string; text: string }[];
  business: BusinessProfile;
}

export interface Writer {
  extract(input: { messageText: string; business: BusinessProfile }): Promise<Extraction>;
  draft(input: DraftInput): Promise<string>;
}

export const FIELD_QUESTIONS: Record<ScorecardField, string> = {
  budget: "Roughly what budget are you working with for this?",
  timeline: "When are you hoping to have this in place?",
  authority: "Who else is involved in deciding on this on your side?",
  contact: "What's the best email to reach you at?",
};
