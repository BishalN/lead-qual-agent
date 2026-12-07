import { EMPTY_EXTRACTION, type Extraction } from "../../core/reduce";
import { mockAuthority, mockTimelineDays, parseMockAmount } from "../mock/parse";
import { FIELD_QUESTIONS, type DraftInput, type Writer } from "./port";

/**
 * Template writer for local dev and tests. Extraction mimics the LLM's
 * structured output with deterministic regexes, so evidence quotes are real
 * substrings by construction. Drafts are templates: no model, fully
 * deterministic.
 */

const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.]+/;
const PHONE_RE = /\+?\d[\d\s()-]{7,}\d/;

function findQuote(text: string, re: RegExp): { value: string; evidenceQuote: string } | null {
  const m = text.match(re);
  if (m === null || m.index === undefined) return null;
  return { value: m[0], evidenceQuote: m[0] };
}

export function createMockWriter(): Writer {
  return {
    async extract({ messageText }): Promise<Extraction> {
      const budgetMatch =
        findQuote(messageText, /\$\s?\d[\d,]*(?:\.\d+)?\s?[kKmM]?(?:\s?(?:usd|dollars|bucks))?(?:\s?(?:a|per|each)\s?month|\s?monthly|\/mo)?/i) ??
        findQuote(messageText, /\b\d[\d,]*(?:\.\d+)?\s?[kKmM]?\s?(?:usd|dollars|bucks)\b/i);
      const timelineMatch = findQuote(
        messageText,
        /\b(asap|urgent|this week|next week|this month|next month|this quarter|next quarter|next year|in \d+ (?:days?|weeks?|months?)|20\d{2}-\d{2}-\d{2})\b/i,
      );
      const contactMatch = findQuote(messageText, EMAIL_RE) ?? findQuote(messageText, PHONE_RE);
      const authorityBand = mockAuthority(messageText);
      const out: Extraction = {
        budget:
          budgetMatch !== null && parseMockAmount(budgetMatch.value) !== null
            ? {
                ...budgetMatch,
                amount: parseMockAmount(budgetMatch.value) as number,
                period: /(?:a|per|each)\s?month|monthly|\/mo/i.test(budgetMatch.value)
                  ? "per_month"
                  : /year|annual/i.test(budgetMatch.value)
                    ? "per_year"
                    : "one_time",
              }
            : null,
        timeline:
          timelineMatch !== null && mockTimelineDays(timelineMatch.value) !== null
            ? { ...timelineMatch, daysFromNow: mockTimelineDays(timelineMatch.value) as number }
            : null,
        contact: contactMatch,
        authority:
          authorityBand !== null
            ? { value: authorityBand, evidenceQuote: messageText, band: authorityBand }
            : null,
      };
      void EMPTY_EXTRACTION;
      return out;
    },

    async draft(d: DraftInput): Promise<string> {
      switch (d.intent) {
        case "ask": {
          const field = d.field ?? "budget";
          return `Thanks, that helps. ${FIELD_QUESTIONS[field]}`;
        }
        case "offer_slots":
          return `Great, it sounds like we could genuinely help. Here are a few times for a free 30-minute discovery call: ${(d.slots ?? []).join(
            ", or ",
          )}. Do any of those work for you?`;
        case "booked":
          return "You're booked, thanks! I've locked in the call you picked and a calendar invite is on its way.";
        case "handoff_note":
          return "Thanks for your patience, someone from our team will take over and get back to you shortly.";
        case "close":
          return "Thanks for reaching out! If anything changes on your side, we're here.";
        case "acknowledge":
          return "Thanks for sharing that.";
      }
    },
  };
}
