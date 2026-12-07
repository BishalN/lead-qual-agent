import { afterEach, describe, expect, it, vi } from "vitest";
import type { JudgeRequest } from "@/core/judge-port";
import { QUALIFICATION_QUESTIONS, getQuestion } from "@/core/questions";
import { createClefJudge } from "@/server/judge/clefJudge";

const REQUEST: JudgeRequest = {
  state: {
    leadText: "We want to automate invoice processing. Budget is $3k a month.",
    recentMessages: [{ sender: "lead", text: "We want to automate invoice processing. Budget is $3k a month." }],
    pendingQuestion: null,
    rubric: "Judge only what the text supports.",
  },
  questions: [getQuestion("budget_stated"), getQuestion("budget_band"), getQuestion("need_fit")],
  seed: 42,
};

function clefResponse(): object {
  return {
    success: true,
    result: {
      answers: {
        budget_stated: { noul: 0.93 },
        budget_band: { choice: "option_1", probabilities: { option_1: 0.6, option_2: 0.15, option_3: 0.15, option_4: 0.1 }, confidence: 0.6 },
        need_fit: { score: 2, probabilities: [0.1, 0.2, 0.6, 0.1] },
      },
      usage: { input_tokens: 1234 },
    },
  };
}

describe("createClefJudge", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("posts the typed questions to the account endpoint and parses typed answers", async () => {
    const seen: { url: string; auth: string; body: { model: string; questions: Record<string, { type: string }> } | null } = { url: "", auth: "", body: null };
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      seen.url = String(url);
      seen.auth = String((init?.headers as Record<string, string>).Authorization);
      seen.body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify(clefResponse()), { status: 200 });
    });

    const judge = createClefJudge({ accountId: "acct-1", apiToken: "tok-1", model: "clef-flash" });
    const out = await judge.ask(REQUEST);

    expect(seen.url).toBe("https://api.cloudflare.com/client/v4/accounts/acct-1/ai/run/@cf/cloudflare/clef-flash");
    expect(seen.auth).toBe("Bearer tok-1");
    expect(seen.body?.model).toBe("clef-flash");
    expect(seen.body?.questions.budget_stated?.type).toBe("noul");
    expect(seen.body?.questions.budget_band?.type).toBe("choice");
    expect(seen.body?.questions.need_fit?.type).toBe("score");

    expect(out).toHaveLength(3);
    const noul = out.find((j) => j.questionId === "budget_stated");
    expect(noul?.answer).toEqual({ kind: "noul", yes: 0.93 });
    expect(noul?.modelId).toBe("clef:clef-flash");
    expect(noul?.inputTokens).toBe(1234);

    // Choice probabilities must be unshuffled back to real option ids.
    const choice = out.find((j) => j.questionId === "budget_band");
    if (choice?.answer.kind !== "choice") throw new Error("expected choice answer");
    const realOptions = getQuestion("budget_band");
    if (realOptions.kind !== "choice") throw new Error("expected choice question");
    const ids = Object.keys(choice.answer.probabilities);
    expect(ids).toHaveLength(realOptions.options.length);
    for (const id of ids) expect(realOptions.options.map((o) => o.id)).toContain(id);
    const total = Object.values(choice.answer.probabilities).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1, 6);

    const score = out.find((j) => j.questionId === "need_fit");
    if (score?.answer.kind !== "score") throw new Error("expected score answer");
    expect(score.answer.probabilities["2"]).toBeCloseTo(0.6, 6);
  });

  it("falls back to the mock judge when the API errors (daily cap, network)", async () => {
    vi.stubGlobal("fetch", async () => new Response("insufficient neurons", { status: 429 }));
    const judge = createClefJudge({ accountId: "acct-1", apiToken: "tok-1", model: "clef-flash" });
    const out = await judge.ask(REQUEST);
    expect(out.length).toBeGreaterThan(0);
    for (const j of out) expect(j.modelId).toBe("mock-judge-v1");
  });

  it("handles the full qualification catalog without dropping kinds", async () => {
    vi.stubGlobal("fetch", async () => {
      const answers: Record<string, unknown> = {};
      for (const q of QUALIFICATION_QUESTIONS) {
        if (q.kind === "noul") answers[q.id] = { noul: 0.5 };
        else if (q.kind === "choice") {
          const probabilities: Record<string, number> = {};
          q.options.forEach((_, i) => {
            probabilities[`option_${i + 1}`] = 1 / q.options.length;
          });
          answers[q.id] = { choice: "option_1", probabilities };
        } else {
          answers[q.id] = { score: 1, probabilities: q.levels.map(() => 1 / q.levels.length) };
        }
      }
      return new Response(JSON.stringify({ success: true, result: { answers, usage: { input_tokens: 10 } } }), { status: 200 });
    });
    const judge = createClefJudge({ accountId: "a", apiToken: "t", model: "clef-flash" });
    const out = await judge.ask({ ...REQUEST, questions: QUALIFICATION_QUESTIONS });
    expect(out).toHaveLength(QUALIFICATION_QUESTIONS.length);
  });
});
