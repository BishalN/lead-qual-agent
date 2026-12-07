import { describe, expect, it } from "vitest";
import { advance, automationHalted, type ThreadPhase } from "@/core/thread";

describe("thread state machine", () => {
  it("follows the happy path new -> qualifying -> ready -> booked", () => {
    let p: ThreadPhase = "new";
    p = advance(p, { kind: "inbound_message" });
    expect(p).toBe("qualifying");
    p = advance(p, { kind: "asked_question" });
    expect(p).toBe("qualifying");
    p = advance(p, { kind: "offered_slots" });
    expect(p).toBe("ready");
    p = advance(p, { kind: "slot_picked" });
    expect(p).toBe("booked");
  });

  it("halts automation in terminal-for-automation phases", () => {
    expect(automationHalted("escalated")).toBe(true);
    expect(automationHalted("quarantined")).toBe(true);
    expect(automationHalted("closed")).toBe(true);
    expect(automationHalted("booked")).toBe(true);
    expect(automationHalted("qualifying")).toBe(false);
  });

  it("escalation from qualifying, and human release back to qualifying", () => {
    let p = advance("qualifying", { kind: "escalated" });
    expect(p).toBe("escalated");
    p = advance(p, { kind: "human_released" });
    expect(p).toBe("qualifying");
  });

  it("ignores events with no transition instead of crashing", () => {
    expect(advance("closed", { kind: "inbound_message" })).toBe("closed");
    expect(advance("booked", { kind: "offered_slots" })).toBe("booked");
  });

  it("quarantine can only be released by a human", () => {
    const p = advance("qualifying", { kind: "quarantined" });
    expect(advance(p, { kind: "inbound_message" })).toBe("quarantined");
    expect(advance(p, { kind: "human_released" })).toBe("qualifying");
  });
});
