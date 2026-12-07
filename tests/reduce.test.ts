import { describe, expect, it } from "vitest";
import { DEFAULT_BUSINESS } from "@/core/business";
import { reduceScorecard, verifyEvidence } from "@/core/reduce";
import { emptyScorecard } from "@/core/scorecard";
import { THRESHOLDS_V0 } from "@/core/thresholds";
import { choiceJudgment, messageId, noulJudgment, scoreJudgment } from "./fixtures";

const base = {
  card: emptyScorecard(),
  thresholds: THRESHOLDS_V0,
  business: DEFAULT_BUSINESS,
  now: new Date("2026-12-07T00:00:00Z"),
};

describe("verifyEvidence", () => {
  it("keeps values whose quote is a substring of the message", () => {
    const e = verifyEvidence(
      { budget: { value: "$20k", evidenceQuote: "budget is $20k" }, timeline: null, contact: null },
      "Our budget is $20k for this quarter",
    );
    expect(e.budget).not.toBeNull();
  });

  it("rejects fabricated quotes", () => {
    const e = verifyEvidence(
      { budget: { value: "$20k", evidenceQuote: "budget is $20k" }, timeline: null, contact: null },
      "we want to automate invoices",
    );
    expect(e.budget).toBeNull();
  });
});

describe("reduceScorecard", () => {
  it("fills budget only when extraction, evidence, and the judge gate all pass", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { budget: { value: "$20k", evidenceQuote: "budget is $20k" }, timeline: null, contact: null },
      judgments: [noulJudgment("budget_stated", 0.9), choiceJudgment("budget_band", { in_range: 0.85, under_floor: 0.1, above_range: 0.05 })],
      messageId: messageId(),
      messageText: "Our budget is $20k",
    });
    expect(r.card.budget).toMatchObject({ status: "filled", band: "in_range" });
  });

  it("leaves budget open when the companion noul is weak", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { budget: { value: "$20k", evidenceQuote: "budget is $20k" }, timeline: null, contact: null },
      judgments: [noulJudgment("budget_stated", 0.3), choiceJudgment("budget_band", { in_range: 0.9 })],
      messageId: messageId(),
      messageText: "Our budget is $20k",
    });
    expect(r.card.budget.status).toBe("open");
  });

  it("rejects fabricated evidence even when the judge is confident", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { budget: { value: "$20k", evidenceQuote: "budget is $20k" }, timeline: null, contact: null },
      judgments: [noulJudgment("budget_stated", 0.99), choiceJudgment("budget_band", { in_range: 0.99 })],
      messageId: messageId(),
      messageText: "we build websites",
    });
    expect(r.card.budget.status).toBe("open");
    expect(r.rejectedEvidence).toEqual(["budget"]);
  });

  it("never fills authority from a bare judgment without role words in the text", () => {
    // Regression: clef once answered decision_maker at p>=0.7 on "We want it
    // in 2 weeks", filling authority on no evidence and closing a hot thread.
    const r = reduceScorecard({
      ...base,
      extraction: { budget: null, timeline: null, contact: null },
      judgments: [choiceJudgment("authority", { decision_maker: 0.85, not_stated: 0.15 })],
      messageId: messageId(),
      messageText: "We want it in 2 weeks",
    });
    expect(r.card.authority.status).toBe("open");
  });

  it("fills authority from role words even when the judge hallucinates a different band", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { budget: null, timeline: null, contact: null },
      judgments: [choiceJudgment("authority", { influencer: 0.9, not_stated: 0.1 })],
      messageId: messageId(),
      messageText: "I'm the founder, let's book a call",
    });
    expect(r.card.authority).toMatchObject({ status: "filled", band: "decision_maker" });
  });

  it("fills authority from role words when the judge is unsure", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { budget: null, timeline: null, contact: null },
      judgments: [choiceJudgment("authority", { not_stated: 0.6, decision_maker: 0.4 })],
      messageId: messageId(),
      messageText: "I'm the founder of a dental clinic",
    });
    expect(r.card.authority).toMatchObject({ status: "filled", band: "decision_maker" });
  });

  it("assesses need_fit from a confident score judgment", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { budget: null, timeline: null, contact: null },
      judgments: [scoreJudgment("need_fit", { "2": 0.8, "1": 0.2 })],
      messageId: messageId(),
      messageText: "we need help processing invoices",
    });
    expect(r.card.needFit).toMatchObject({ status: "assessed", level: 2 });
  });

  it("under-floor budgets still fill, with the under_floor band for the policy", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { budget: { value: "$500", evidenceQuote: "have $500" }, timeline: null, contact: null },
      judgments: [noulJudgment("budget_stated", 0.95), choiceJudgment("budget_band", { under_floor: 0.9, in_range: 0.1 })],
      messageId: messageId(),
      messageText: "we only have $500",
    });
    expect(r.card.budget).toMatchObject({ status: "filled", band: "under_floor" });
  });
});
