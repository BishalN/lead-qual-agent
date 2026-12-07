import { z } from "zod";
import type { BusinessProfile } from "../../core/business";
import { EMPTY_EXTRACTION, type Extraction } from "../../core/reduce";
import { extractJson, type LlamaClient } from "../llm/llama";
import { FIELD_QUESTIONS, type DraftInput, type Writer } from "./port";

/**
 * LLM writer over the Meta Llama API. Extraction is structured: the model
 * returns typed fields (amount, period, day distance, authority band) plus
 * the exact quote each value came from. Code (reduce.ts) rejects anything
 * whose quote is not a substring of the message and does all banding, so the
 * model never does arithmetic that decides anything.
 */

const ExtractionSchema = z.object({
  budget: z
    .object({
      value: z.string(),
      quote: z.string(),
      amount: z.number().positive().finite(),
      period: z.enum(["one_time", "per_month", "per_year"]),
      currency: z.string().max(12).optional(),
    })
    .nullable(),
  timeline: z
    .object({ value: z.string(), quote: z.string(), daysFromNow: z.number().min(0).finite() })
    .nullable(),
  contact: z.object({ value: z.string(), quote: z.string() }).nullable(),
  authority: z
    .object({
      band: z.enum(["decision_maker", "shares_decision", "influencer", "no_role"]),
      value: z.string(),
      quote: z.string(),
    })
    .nullable(),
});

export function createLlamaWriter(input: { client: LlamaClient; modelId: string }): Writer {
  return {
    async extract({ messageText, business }): Promise<Extraction> {
      const prompt = [
        "Extract values from this lead message for a qualification scorecard.",
        "Reply with ONE JSON object, no prose:",
        '{"budget": {"value": string, "quote": string, "amount": number, "period": "one_time"|"per_month"|"per_year", "currency": string} | null,',
        ' "timeline": {"value": string, "quote": string, "daysFromNow": number} | null,',
        ' "contact": {"value": string, "quote": string} | null,',
        ' "authority": {"band": "decision_maker"|"shares_decision"|"influencer"|"no_role", "value": string, "quote": string} | null}',
        "Rules:",
        "- quote is the EXACT substring of the message the value came from, copied character for character.",
        "- amount: the budget as a plain number, units expanded (3k -> 3000, 1.5m -> 1500000, 50 lakh -> 5000000). For a range use the lower end (5-6k -> 5000). value keeps the phrase as written.",
        "- period: per_month for /mo, a month, monthly; per_year for a year, annual, yearly; otherwise one_time.",
        "- daysFromNow: whole days until the stated timeframe (in 2 weeks -> 14, next quarter -> 90, next year -> 365).",
        "- currency: ISO code when stated or implied ($ -> USD), otherwise \"unknown\".",
        "- authority: who decides. founder/owner/CEO/I decide -> decision_maker; decides jointly (partner, board) -> shares_decision; must check with someone -> influencer; says they have no say -> no_role.",
        "- Use null for anything the message does not state. Contact means an email address or phone number.",
        "",
        `Message: ${messageText}`,
      ].join("\n");
      void business;
      // One retry on schema/parse failure; after that the fields stay open.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await input.client.chat({ messages: [{ role: "user", content: prompt }], maxTokens: 2048, traceName: "extract" });
          const parsed = ExtractionSchema.parse(extractJson(r.text));
          return {
            budget:
              parsed.budget === null
                ? null
                : { value: parsed.budget.value, evidenceQuote: parsed.budget.quote, amount: parsed.budget.amount, period: parsed.budget.period },
            timeline:
              parsed.timeline === null
                ? null
                : { value: parsed.timeline.value, evidenceQuote: parsed.timeline.quote, daysFromNow: parsed.timeline.daysFromNow },
            contact: parsed.contact === null ? null : { value: parsed.contact.value, evidenceQuote: parsed.contact.quote },
            authority:
              parsed.authority === null
                ? null
                : { value: parsed.authority.value, evidenceQuote: parsed.authority.quote, band: parsed.authority.band },
          };
        } catch {
          if (attempt === 1) return EMPTY_EXTRACTION;
        }
      }
      return EMPTY_EXTRACTION;
    },

    async draft(d: DraftInput): Promise<string> {
      const thread = d.recentMessages.map((m) => `${m.sender}: ${m.text}`).join("\n");
      const kb = d.business.knowledgeBase.map((k) => `- ${k}`).join("\n");
      const task =
        d.intent === "ask" && d.field !== undefined
          ? `Ask this question naturally: "${FIELD_QUESTIONS[d.field]}"`
          : d.intent === "offer_slots"
            ? `Offer these exact slots, copied verbatim: ${(d.slots ?? []).join("; ")}`
            : d.intent === "booked"
              ? "Confirm the booking the lead just made: thank them, restate the slot they picked from the conversation, and say a calendar invite follows by email."
              : d.intent === "handoff_note"
              ? "Say a person from the team will take over and reply shortly."
              : d.intent === "close"
                ? "Close the conversation politely. Do not ask anything."
                : "Acknowledge and answer briefly.";
      const prompt = [
        `You are the friendly first reply for ${d.business.name}. ${d.business.tagline}`,
        `Style: ${d.business.toneGuide}`,
        "You may only state facts from this knowledge base:",
        kb,
        "Never invent prices, dates, features, or promises.",
        "",
        `Task: ${task}`,
        "Write only the reply text, one to three short sentences.",
        "",
        "Conversation so far:",
        thread,
      ].join("\n");
      // Reasoning models spend most of the budget on thinking; a low cap
      // returns empty content on longer prompts (seen live on offer_slots).
      const r = await input.client.chat({ messages: [{ role: "user", content: prompt }], maxTokens: 8192, temperature: 0.3, traceName: "draft" });
      return r.text.trim();
    },
  };
}
