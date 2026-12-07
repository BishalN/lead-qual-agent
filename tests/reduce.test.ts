import { describe, expect, it } from "vitest";
import { DEFAULT_BUSINESS } from "@/core/business";
import { reduceScorecard, verifyEvidence, type ExtractedBudget, type ExtractedTimeline, type Extraction } from "@/core/reduce";
import { emptyScorecard } from "@/core/scorecard";
import { THRESHOLDS_V0 } from "@/core/thresholds";
import { choiceJudgment, messageId, noulJudgment, scoreJudgment } from "./fixtures";

const base = {
  card: emptyScorecard(),
  thresholds: THRESHOLDS_V0,
  business: DEFAULT_BUSINESS,
  now: new Date("2026-12-07T00:00:00Z"),
};

function budget(partial: Partial<ExtractedBudget> & Pick<ExtractedBudget, "value" | "evidenceQuote" | "amount">): ExtractedBudget {
  return { period: "one_time", ...partial };
}

function timeline(partial: Partial<ExtractedTimeline> & Pick<ExtractedTimeline, "value" | "evidenceQuote" | "daysFromNow">): ExtractedTimeline {
  return partial;
}

const noExtraction: Extraction = { budget: null, timeline: null, contact: null, authority: null };

const strongBudgetGate = [
  noulJudgment("budget_stated", 0.9),
  choiceJudgment("budget_band", { in_range: 0.85, under_floor: 0.1, above_range: 0.05 }),
];

describe("verifyEvidence", () => {
  it("keeps values whose quote is a substring of the message", () => {
    const e = verifyEvidence(
      { ...noExtraction, budget: budget({ value: "$20k", evidenceQuote: "budget is $20k", amount: 20000 }) },
      "Our budget is $20k for this quarter",
    );
    expect(e.budget).not.toBeNull();
  });

  it("rejects fabricated quotes", () => {
    const e = verifyEvidence(
      { ...noExtraction, budget: budget({ value: "$20k", evidenceQuote: "budget is $20k", amount: 20000 }) },
      "we want to automate invoices",
    );
    expect(e.budget).toBeNull();
  });
});

describe("reduceScorecard", () => {
  it("fills budget only when extraction, evidence, and the judge gate all pass", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { ...noExtraction, budget: budget({ value: "$20k", evidenceQuote: "budget is $20k", amount: 20000 }) },
      judgments: strongBudgetGate,
      messageId: messageId(),
      messageText: "Our budget is $20k",
    });
    expect(r.card.budget).toMatchObject({ status: "filled", band: "in_range" });
  });

  it("leaves budget open when the companion noul is weak", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { ...noExtraction, budget: budget({ value: "$20k", evidenceQuote: "budget is $20k", amount: 20000 }) },
      judgments: [noulJudgment("budget_stated", 0.3), choiceJudgment("budget_band", { in_range: 0.9 })],
      messageId: messageId(),
      messageText: "Our budget is $20k",
    });
    expect(r.card.budget.status).toBe("open");
  });

  it("rejects fabricated evidence even when the judge is confident", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { ...noExtraction, budget: budget({ value: "$20k", evidenceQuote: "budget is $20k", amount: 20000 }) },
      judgments: [noulJudgment("budget_stated", 0.99), choiceJudgment("budget_band", { in_range: 0.99 })],
      messageId: messageId(),
      messageText: "we build websites",
    });
    expect(r.card.budget.status).toBe("open");
    expect(r.rejectedEvidence).toEqual(["budget"]);
  });

  it("bands a bare 3k under the floor", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { ...noExtraction, budget: budget({ value: "3k", evidenceQuote: "budget is 3k", amount: 3000 }) },
      judgments: strongBudgetGate,
      messageId: messageId(),
      messageText: "Our budget is 3k.",
    });
    expect(r.card.budget).toMatchObject({ status: "filled", band: "under_floor" });
  });

  it("annualizes a monthly range at its lower end (around 5-6k/mo -> 60k/yr, above range)", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { ...noExtraction, budget: budget({ value: "5-6k/mo", evidenceQuote: "around 5-6k/mo", amount: 5000, period: "per_month" }) },
      judgments: strongBudgetGate,
      messageId: messageId(),
      messageText: "Budget is around 5-6k/mo.",
    });
    expect(r.card.budget).toMatchObject({ status: "filled", band: "above_range" });
  });

  it("takes a yearly amount as the engagement amount ($40,000 a year -> in range)", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { ...noExtraction, budget: budget({ value: "$40,000 a year", evidenceQuote: "$40,000 a year", amount: 40000, period: "per_year" }) },
      judgments: strongBudgetGate,
      messageId: messageId(),
      messageText: "Budget is $40,000 a year.",
    });
    expect(r.card.budget).toMatchObject({ status: "filled", band: "in_range" });
  });

  it("expands lakh units (50 lakh -> 5,000,000, above range)", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { ...noExtraction, budget: budget({ value: "50 lakh", evidenceQuote: "50 lakh", amount: 5_000_000 }) },
      judgments: strongBudgetGate,
      messageId: messageId(),
      messageText: "Budget is 50 lakh.",
    });
    expect(r.card.budget).toMatchObject({ status: "filled", band: "above_range" });
  });

  it("stays open when nothing was stated", () => {
    const r = reduceScorecard({
      ...base,
      extraction: noExtraction,
      judgments: strongBudgetGate,
      messageId: messageId(),
      messageText: "No budget yet, just exploring.",
    });
    expect(r.card.budget.status).toBe("open");
  });

  it("bands the extracted day distance in code", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { ...noExtraction, timeline: timeline({ value: "in 2 weeks", evidenceQuote: "in 2 weeks", daysFromNow: 14 }) },
      judgments: [noulJudgment("timeline_stated", 0.9), choiceJudgment("timeline_band", { within_30_days: 0.9 })],
      messageId: messageId(),
      messageText: "We want it in 2 weeks",
    });
    expect(r.card.timeline).toMatchObject({ status: "filled", band: "within_30_days" });
  });

  it("never fills authority from a bare judgment without an extraction", () => {
    // Regression: clef once answered decision_maker at p>=0.7 on "We want it
    // in 2 weeks", filling authority on no evidence and closing a hot thread.
    const r = reduceScorecard({
      ...base,
      extraction: noExtraction,
      judgments: [choiceJudgment("authority", { decision_maker: 0.85, not_stated: 0.15 })],
      messageId: messageId(),
      messageText: "We want it in 2 weeks",
    });
    expect(r.card.authority.status).toBe("open");
  });

  it("fills authority from a quote-verified extraction", () => {
    const r = reduceScorecard({
      ...base,
      extraction: {
        ...noExtraction,
        authority: { value: "founder", evidenceQuote: "I'm the founder", band: "decision_maker" },
      },
      judgments: [choiceJudgment("authority", { not_stated: 0.6, decision_maker: 0.4 })],
      messageId: messageId(),
      messageText: "I'm the founder of a dental clinic",
    });
    expect(r.card.authority).toMatchObject({ status: "filled", band: "decision_maker" });
  });

  it("rejects an authority extraction whose quote is fabricated", () => {
    const r = reduceScorecard({
      ...base,
      extraction: {
        ...noExtraction,
        authority: { value: "founder", evidenceQuote: "I'm the founder", band: "decision_maker" },
      },
      judgments: [],
      messageId: messageId(),
      messageText: "I need to check with my boss",
    });
    expect(r.card.authority.status).toBe("open");
    expect(r.rejectedEvidence).toEqual(["authority"]);
  });

  it("assesses need_fit from a confident score judgment", () => {
    const r = reduceScorecard({
      ...base,
      extraction: noExtraction,
      judgments: [scoreJudgment("need_fit", { "2": 0.8, "1": 0.2 })],
      messageId: messageId(),
      messageText: "we need help processing invoices",
    });
    expect(r.card.needFit).toMatchObject({ status: "assessed", level: 2 });
  });

  it("under-floor budgets still fill, with the under_floor band for the policy", () => {
    const r = reduceScorecard({
      ...base,
      extraction: { ...noExtraction, budget: budget({ value: "$500", evidenceQuote: "have $500", amount: 500 }) },
      judgments: [noulJudgment("budget_stated", 0.95), choiceJudgment("budget_band", { under_floor: 0.9, in_range: 0.1 })],
      messageId: messageId(),
      messageText: "we only have $500",
    });
    expect(r.card.budget).toMatchObject({ status: "filled", band: "under_floor" });
  });
});
