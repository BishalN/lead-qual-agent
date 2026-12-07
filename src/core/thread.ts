/**
 * Thread state machine. The ONLY owner of where a conversation is.
 * Transitions are driven by policy decisions and human actions, never by
 * model output directly.
 */

export type ThreadPhase =
  | "new"
  | "qualifying"
  | "ready"
  | "booked"
  | "escalated"
  | "closed"
  | "quarantined";

export type ThreadEvent =
  | { kind: "inbound_message" }
  | { kind: "asked_question" }
  | { kind: "offered_slots" }
  | { kind: "slot_picked" }
  | { kind: "escalated" }
  | { kind: "quarantined" }
  | { kind: "closed" }
  | { kind: "human_released" };

const TRANSITIONS: Readonly<Record<ThreadPhase, Partial<Record<ThreadEvent["kind"], ThreadPhase>>>> = {
  new: {
    inbound_message: "qualifying",
    escalated: "escalated",
    quarantined: "quarantined",
    closed: "closed",
  },
  qualifying: {
    asked_question: "qualifying",
    offered_slots: "ready",
    escalated: "escalated",
    quarantined: "quarantined",
    closed: "closed",
  },
  ready: {
    slot_picked: "booked",
    asked_question: "qualifying",
    escalated: "escalated",
    quarantined: "quarantined",
    closed: "closed",
  },
  booked: {
    escalated: "escalated",
    closed: "closed",
  },
  escalated: {
    human_released: "qualifying",
    closed: "closed",
  },
  closed: {},
  quarantined: {
    human_released: "qualifying",
    closed: "closed",
  },
};

export function advance(phase: ThreadPhase, event: ThreadEvent): ThreadPhase {
  const next = TRANSITIONS[phase][event.kind];
  return next ?? phase;
}

/** Terminal for automation: the agent must not send anything while in these. */
export function automationHalted(phase: ThreadPhase): boolean {
  return phase === "escalated" || phase === "closed" || phase === "quarantined" || phase === "booked";
}
