import { describe, expect, it } from "vitest";
import { DEFAULT_BUSINESS, authorityFromWords, bandBudget, bandTimeline, parseBudgetAmount } from "@/core/business";

describe("parseBudgetAmount", () => {
  it("parses dollar amounts with suffixes", () => {
    expect(parseBudgetAmount("$20k")).toBe(20000);
    expect(parseBudgetAmount("$8,500")).toBe(8500);
    expect(parseBudgetAmount("around $1.5m")).toBe(1_500_000);
    expect(parseBudgetAmount("20k usd")).toBe(20000);
    expect(parseBudgetAmount("about 5000 dollars")).toBe(5000);
  });
  it("returns null when no amount", () => {
    expect(parseBudgetAmount("not sure yet")).toBeNull();
  });
});

describe("bandBudget", () => {
  it("bands against the business floor and range", () => {
    expect(bandBudget(1000, DEFAULT_BUSINESS)).toBe("under_floor");
    expect(bandBudget(10000, DEFAULT_BUSINESS)).toBe("in_range");
    expect(bandBudget(100000, DEFAULT_BUSINESS)).toBe("above_range");
  });
});

describe("bandTimeline", () => {
  const now = new Date("2026-12-07T00:00:00Z");
  it("buckets relative and absolute timelines in code", () => {
    expect(bandTimeline("asap", now)).toBe("within_30_days");
    expect(bandTimeline("in 2 weeks", now)).toBe("within_30_days");
    expect(bandTimeline("in 2 months", now)).toBe("one_to_three_months");
    expect(bandTimeline("next quarter", now)).toBe("one_to_three_months");
    expect(bandTimeline("sometime next year", now)).toBe("later");
    expect(bandTimeline("2027-01-15", now)).toBe("one_to_three_months");
  });
});

describe("authorityFromWords", () => {
  it("reads role words, not claimed seniority", () => {
    expect(authorityFromWords("I'm the founder")).toBe("decision_maker");
    expect(authorityFromWords("I decide together with my partner")).toBe("shares_decision");
    expect(authorityFromWords("I need to check with my boss")).toBe("influencer");
    expect(authorityFromWords("hello there")).toBeNull();
  });
});

describe("parseBudgetAmount edge cases (judge weak spots)", () => {
  it("parses bare k-suffix amounts without a currency sign", () => {
    expect(parseBudgetAmount("budget is 3k")).toBe(3000);
    expect(parseBudgetAmount("we have 20K")).toBe(20000);
  });
  it("annualizes recurring monthly amounts", () => {
    expect(parseBudgetAmount("$3k a month")).toBe(36000);
    expect(parseBudgetAmount("$2k per month")).toBe(24000);
    expect(parseBudgetAmount("3k monthly")).toBe(36000);
  });
});
