import { describe, expect, it } from "vitest";
import { DEFAULT_BUSINESS, bandBudget, bandTimelineDays } from "@/core/business";

describe("bandBudget", () => {
  it("bands against the business floor and range", () => {
    expect(bandBudget(1000, DEFAULT_BUSINESS)).toBe("under_floor");
    expect(bandBudget(10000, DEFAULT_BUSINESS)).toBe("in_range");
    expect(bandBudget(100000, DEFAULT_BUSINESS)).toBe("above_range");
  });
});

describe("bandTimelineDays", () => {
  it("buckets the extracted day distance in code", () => {
    expect(bandTimelineDays(0)).toBe("within_30_days");
    expect(bandTimelineDays(14)).toBe("within_30_days");
    expect(bandTimelineDays(30)).toBe("within_30_days");
    expect(bandTimelineDays(60)).toBe("one_to_three_months");
    expect(bandTimelineDays(90)).toBe("one_to_three_months");
    expect(bandTimelineDays(365)).toBe("later");
  });
});
