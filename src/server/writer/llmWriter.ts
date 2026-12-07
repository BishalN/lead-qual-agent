import { z } from "zod";
import type { BusinessProfile } from "../../core/business";
import { EMPTY_EXTRACTION, type Extraction } from "../../core/reduce";
import { extractJson, type LlamaClient } from "../llm/llama";
import { FIELD_QUESTIONS, type DraftInput, type Writer } from "./port";

/**
 * LLM writer over the Meta Llama API. Extraction returns each value with the
 * exact quote it came from; code (reduce.ts) rejects anything whose quote is
 * not a substring of the message.
 */

const ExtractionSchema = z.object({
  budget: z.object({ value: z.string(), quote: z.string() }).nullable(),
  timeline: z.object({ value: z.string(), quote: z.string() }).nullable(),
  contact: z.object({ value: z.string(), quote: z.string() }).nullable(),
});

export function createLlamaWriter(input: { client: LlamaClient; modelId: string }): Writer {
  return {
    async extract({ messageText, business }): Promise<Extraction> {
      const prompt = [
        "Extract values from this lead message for a qualification scorecard.",
        "Reply with ONE JSON object: {\"budget\": {\"value\": string, \"quote\": string} | null, \"timeline\": {...} | null, \"contact\": {...} | null}.",
        "Rules: quote must be the EXACT substring of the message the value came from, copied character for character. Use null when the message does not state the value. Contact means an email address or phone number.",
        "",
        `Message: ${messageText}`,
      ].join("\n");
      void business;
      try {
        const r = await input.client.chat({ messages: [{ role: "user", content: prompt }], maxTokens: 2048, traceName: "extract" });
        const parsed = ExtractionSchema.parse(extractJson(r.text));
        return {
          budget: parsed.budget === null ? null : { value: parsed.budget.value, evidenceQuote: parsed.budget.quote },
          timeline: parsed.timeline === null ? null : { value: parsed.timeline.value, evidenceQuote: parsed.timeline.quote },
          contact: parsed.contact === null ? null : { value: parsed.contact.value, evidenceQuote: parsed.contact.quote },
        };
      } catch {
        return EMPTY_EXTRACTION;
      }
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
