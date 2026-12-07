import { describe, expect, it } from "vitest";
import { createLlamaClient, extractJson } from "@/server/llm/llama";
import { createLlmJudge } from "@/server/judge/llmJudge";
import { createLlamaWriter } from "@/server/writer/llmWriter";
import { QUALIFICATION_QUESTIONS } from "@/core/questions";
import { DEFAULT_BUSINESS } from "@/core/business";

/**
 * Live smoke test against Meta's Model API. Skipped unless MODEL_API_KEY is
 * set: `MODEL_API_KEY=... npx vitest run tests/live`. This is the probe that
 * proves the wire shape; the unit tests never touch the network.
 */

const KEY = process.env.MODEL_API_KEY;
const BASE = process.env.MODEL_API_BASE ?? "https://api.meta.ai/v1";
const MODEL = process.env.MODEL_NAME ?? "muse-spark-1.3";

describe.skipIf(KEY === undefined)("live Meta Model API", () => {
  const client = createLlamaClient({ apiKey: KEY as string, baseUrl: BASE, model: MODEL });

  it("chat completions returns content", async () => {
    const r = await client.chat({ messages: [{ role: "user", content: "Reply with the single word: ok" }] });
    expect(r.text.toLowerCase()).toContain("ok");
  }, 30000);

  it("the LLM judge answers the question catalog with probabilities", async () => {
    const judge = createLlmJudge({ client, modelId: MODEL });
    const judgments = await judge.ask({
      state: {
        leadText: "Our budget is $20k and we want to start next month. I'm the founder.",
        recentMessages: [{ sender: "lead", text: "Our budget is $20k and we want to start next month. I'm the founder." }],
        pendingQuestion: null,
        rubric: `Ideal customer: ${DEFAULT_BUSINESS.idealCustomer}`,
      },
      questions: QUALIFICATION_QUESTIONS,
      seed: 42,
    });
    expect(judgments.length).toBe(QUALIFICATION_QUESTIONS.length);
    const budget = judgments.find((j) => j.questionId === "budget_band");
    expect(budget).toBeDefined();
    if (budget?.answer.kind === "choice") {
      const total = Object.values(budget.answer.probabilities).reduce((a, b) => a + b, 0);
      expect(total).toBeGreaterThan(0.9);
      expect(total).toBeLessThan(1.1);
    }
  }, 60000);

  it("the LLM writer extracts values with verbatim evidence quotes", async () => {
    const writer = createLlamaWriter({ client, modelId: MODEL });
    const message = "We have about $15k set aside and need this running by next month. Reach me at maya@example.com";
    const e = await writer.extract({ messageText: message, business: DEFAULT_BUSINESS });
    expect(e.budget).not.toBeNull();
    expect(e.contact).not.toBeNull();
    for (const v of [e.budget, e.timeline, e.contact]) {
      if (v !== null) expect(message.toLowerCase()).toContain(v.evidenceQuote.toLowerCase());
    }
  }, 30000);

  it("structured extraction handles messy real-world budget phrases", async () => {
    const writer = createLlamaWriter({ client, modelId: MODEL });
    const cases: Array<{ text: string; amount: number | null; period?: string }> = [
      { text: "Our budget is 3k.", amount: 3000 },
      { text: "Budget is around 5-6k/mo.", amount: 5000, period: "per_month" },
      { text: "Budget is $40,000 a year.", amount: 40000, period: "per_year" },
      { text: "No budget yet, just exploring.", amount: null },
      { text: "Budget is 50 lakh.", amount: 5_000_000 },
    ];
    for (const c of cases) {
      const e = await writer.extract({ messageText: c.text, business: DEFAULT_BUSINESS });
      console.log("EXTRACT", JSON.stringify({ text: c.text, budget: e.budget }));
      if (c.amount === null) {
        expect(e.budget).toBeNull();
      } else {
        expect(e.budget).not.toBeNull();
        expect(e.budget?.amount).toBe(c.amount);
        if (c.period !== undefined) expect(e.budget?.period).toBe(c.period);
        expect(c.text.toLowerCase()).toContain(e.budget?.evidenceQuote.toLowerCase());
      }
    }
  }, 120000);

  it("the LLM writer drafts a reply constrained to the knowledge base", async () => {
    const writer = createLlamaWriter({ client, modelId: MODEL });
    const draft = await writer.draft({
      intent: "ask",
      field: "budget",
      recentMessages: [{ sender: "lead", text: "Hi, we want to automate invoices" }],
      business: DEFAULT_BUSINESS,
    });
    expect(draft.length).toBeGreaterThan(10);
    expect(draft.length).toBeLessThan(600);
  }, 30000);
});
