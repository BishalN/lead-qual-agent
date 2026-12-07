import { describe, expect, it } from "vitest";
import { QUALIFICATION_QUESTIONS } from "@/core/questions";

function q(id: string) {
  const found = QUALIFICATION_QUESTIONS.find((x) => x.id === id);
  if (found === undefined) throw new Error("missing question " + id);
  return JSON.stringify(found);
}

describe("question wording (judge guidance)", () => {
  it("budget_band instructs annualizing recurring monthly amounts", () => {
    expect(q("budget_band")).toMatch(/annual/i);
  });
  it("budget_stated accepts bare k/M-suffix amounts", () => {
    expect(q("budget_stated")).toMatch(/3k|suffix|bare/i);
  });
  it("a slot_picked question exists for the booking path", () => {
    expect(q("slot_picked")).toMatch(/slot/i);
  });
});
