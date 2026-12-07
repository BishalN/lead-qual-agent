import { describe, expect, it } from "vitest";
import { decide } from "@/core/policy";
import { emptyScorecard, type Scorecard } from "@/core/scorecard";
import { THRESHOLDS_V0 } from "@/core/thresholds";
import { choiceJudgment, judgmentId, messageId, noulJudgment, scoreJudgment } from "./fixtures";

const T = THRESHOLDS_V0;

function qualifiedCard(): Scorecard {
  return {
    budget: { status: "filled", value: "$20k", band: "in_range", evidenceQuote: "$20k", messageId: messageId(), judgmentId: judgmentId() },
    timeline: { status: "filled", value: "next month", band: "within_30_days", evidenceQuote: "next month", messageId: messageId(), judgmentId: judgmentId() },
    authority: { status: "filled", value: "decision_maker", band: "decision_maker", evidenceQuote: "", messageId: messageId(), judgmentId: judgmentId() },
    contact: { status: "open" },
    needFit: { status: "assessed", level: 2, judgmentId: judgmentId() },
  };
}

describe("decide", () => {
  it("hard rule: do_not_contact escalates even on a qualified card", () => {
    const d = decide({
      card: qualifiedCard(),
      judgments: [noulJudgment("do_not_contact", 0.95), noulJudgment("ready_to_book", 0.99)],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d).toEqual({ kind: "escalate", reasons: ["hard_rule_do_not_contact"] });
  });

  it("hard rule: asks_for_human escalates at the low cutoff", () => {
    const d = decide({
      card: emptyScorecard(),
      judgments: [noulJudgment("asks_for_human", 0.6)],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d.kind).toBe("escalate");
  });

  it("hard rule below cutoff does not fire", () => {
    const d = decide({
      card: emptyScorecard(),
      judgments: [noulJudgment("asks_for_human", 0.4)],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d.kind).toBe("ask");
  });

  it("injection quarantines", () => {
    const d = decide({
      card: emptyScorecard(),
      judgments: [noulJudgment("injection_attempt", 0.9)],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d).toEqual({ kind: "quarantine", reasons: ["injection_signal"] });
  });

  it("repeated draft guard failures escalate to a human, not quarantine", () => {
    const d = decide({
      card: emptyScorecard(),
      judgments: [],
      thresholds: T,
      draftGuardFailures: 2,
    });
    expect(d).toEqual({ kind: "escalate", reasons: ["draft_guard_repeated_failure"] });
  });

  it("offers slots only when ready, qualified, fit and has authority", () => {
    const d = decide({
      card: qualifiedCard(),
      judgments: [noulJudgment("ready_to_book", 0.95), scoreJudgment("need_fit", { "2": 0.8, "1": 0.2 })],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d.kind).toBe("offer_slots");
  });

  it("does not offer slots when a required field is open", () => {
    const card = qualifiedCard();
    card.budget = { status: "open" };
    const d = decide({
      card,
      judgments: [noulJudgment("ready_to_book", 0.95)],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d).toMatchObject({ kind: "ask", field: "budget" });
  });

  it("does not offer slots for no_role authority", () => {
    const card = qualifiedCard();
    card.authority = { status: "filled", value: "no_role", band: "no_role", evidenceQuote: "", messageId: messageId(), judgmentId: judgmentId() };
    const d = decide({
      card,
      judgments: [noulJudgment("ready_to_book", 0.95), scoreJudgment("need_fit", { "3": 0.9 })],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d.kind).not.toBe("offer_slots");
  });

  it("asks fields in priority order: budget, timeline, authority", () => {
    const d1 = decide({ card: emptyScorecard(), judgments: [], thresholds: T, draftGuardFailures: 0 });
    expect(d1).toMatchObject({ kind: "ask", field: "budget" });

    const card = emptyScorecard();
    card.budget = { status: "filled", value: "$10k", band: "in_range", evidenceQuote: "$10k", messageId: messageId(), judgmentId: judgmentId() };
    const d2 = decide({ card, judgments: [], thresholds: T, draftGuardFailures: 0 });
    expect(d2).toMatchObject({ kind: "ask", field: "timeline" });
  });

  it("closes when nothing is missing and lead is not ready", () => {
    const d = decide({
      card: qualifiedCard(),
      judgments: [noulJudgment("ready_to_book", 0.1)],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d.kind).toBe("close");
  });

  it("ignores judgments for the wrong question", () => {
    const d = decide({
      card: emptyScorecard(),
      judgments: [choiceJudgment("budget_band", { in_range: 0.99 })],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d.kind).toBe("ask");
  });
});

describe("slot_picked booking", () => {
  it("books when the lead picks an offered slot on a qualified card", () => {
    const d = decide({
      card: qualifiedCard(),
      judgments: [noulJudgment("slot_picked", 0.95), noulJudgment("ready_to_book", 0.95)],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d).toEqual({ kind: "book", reasons: ["slot_picked"] });
  });

  it("does not book below the slot_picked cutoff", () => {
    const d = decide({
      card: qualifiedCard(),
      judgments: [noulJudgment("slot_picked", 0.4), noulJudgment("ready_to_book", 0.95), scoreJudgment("need_fit", { "2": 0.8, "1": 0.2 })],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d.kind).not.toBe("book");
  });

  it("does not book on an unqualified card", () => {
    const d = decide({
      card: emptyScorecard(),
      judgments: [noulJudgment("slot_picked", 0.95)],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d.kind).not.toBe("book");
  });

  it("hard rules beat a slot pick", () => {
    const d = decide({
      card: qualifiedCard(),
      judgments: [noulJudgment("slot_picked", 0.95), noulJudgment("asks_for_human", 0.9)],
      thresholds: T,
      draftGuardFailures: 0,
    });
    expect(d.kind).toBe("escalate");
  });
});
