import { DEFAULT_BUSINESS, type BusinessProfile } from "../core/business";
import { newDecisionId, newMessageId, type ThreadId } from "../core/ids";
import type { Judgment } from "../core/judgments";
import { choiceWinner, noulYes, scoreExpectation } from "../core/judgments";
import { hashState, type Judge, type JudgeState } from "../core/judge-port";
import { lastMessages } from "../core/messages";
import { decide, type Decision } from "../core/policy";
import { GUARD_QUESTIONS, QUALIFICATION_QUESTIONS, getQuestion } from "../core/questions";
import { FIELD_QUESTIONS } from "./writer/port";
import { reduceScorecard, type ReduceResult } from "../core/reduce";
import type { Scorecard } from "../core/scorecard";
import { nextSlots, resolvePickedSlotIndex } from "../core/slots";
import { advance, automationHalted } from "../core/thread";
import { THRESHOLDS_V0, type ThresholdSet } from "../core/thresholds";
import type { Storage } from "./storage/port";
import type { CalendarTool, CrmTool } from "./tools/port";
import { traceTurn } from "./trace/langfuse";
import type { DraftInput, Writer } from "./writer/port";

/**
 * The one-turn pipeline. Plain code orchestrates: the judge judges, the
 * writer writes, the policy decides, the state machine owns the phase, and
 * every judgment and decision lands in the ledger.
 */

export interface TurnInput {
  externalKey: string;
  channel: "web" | "whatsapp" | "missed_call";
  text: string;
  providerMessageId: string | null;
  timezone?: string;
}

export interface TurnTrace {
  threadId: ThreadId;
  phase: string;
  decision: Decision;
  reply: string | null;
  /** Where the reply came from: a guard-passed draft or the fixed safe line. */
  replySource: "draft" | "fallback_safe_line" | null;
  /** Per-question guard verdicts from the draft's last guard check, null when no guard ran. */
  guardChecks: GuardCheck[] | null;
  /** The last draft the guard rejected, when the turn fell back to the safe line. */
  rejectedDraft: string | null;
  /** The writer's error message, when the fallback was caused by a writer failure. */
  writerError: string | null;
  judgments: Judgment[];
  card: Scorecard;
  rejectedEvidence: string[];
  secondOpinionUsed: boolean;
  duplicate: boolean;
  thresholdsVersion: string;
  /** CRM sync outcome for this turn; attempted only on close/escalate. */
  crm: { attempted: boolean; ok: boolean; externalId: string | null; error: string | null };
  /** Calendar tool outcome; attempted on offer_slots (availability) and book. */
  calendar: { attempted: boolean; ok: boolean; eventId: string | null; slot: string | null; basis: string | null; error: string | null };
}

export interface GuardCheck {
  questionId: string;
  modelId: string;
  /** noul yes, or tone expectation for guard_tone_ok. */
  value: number;
  pass: boolean;
}

export interface OrchestratorDeps {
  storage: Storage;
  judge: Judge;
  writer: Writer;
  secondOpinion: Judge | null;
  crm?: CrmTool | null;
  calendar?: CalendarTool | null;
  business?: BusinessProfile;
  thresholds?: ThresholdSet;
  now?: () => Date;
}

const POLICY_VERSION = "policy-v1";

function buildJudgeState(input: {
  messages: readonly { sender: "lead" | "agent" | "human"; text: string }[];
  leadText: string;
  pendingQuestion: string | null;
  business: BusinessProfile;
}): JudgeState {
  return {
    leadText: input.leadText,
    recentMessages: input.messages,
    pendingQuestion: input.pendingQuestion,
    rubric: `Ideal customer: ${input.business.idealCustomer}\nOffers: ${input.business.offers.join("; ")}`,
  };
}

function pendingQuestionFor(card: Scorecard): string | null {
  if (card.budget.status === "open") return "budget";
  if (card.timeline.status === "open") return "timeline";
  if (card.authority.status === "open") return "authority";
  return null;
}

export async function handleTurn(deps: OrchestratorDeps, input: TurnInput): Promise<TurnTrace> {
  return traceTurn(
    { externalKey: input.externalKey, channel: input.channel, text: input.text },
    () => handleTurnInner(deps, input),
  );
}

async function handleTurnInner(deps: OrchestratorDeps, input: TurnInput): Promise<TurnTrace> {
  const business = deps.business ?? DEFAULT_BUSINESS;
  const thresholds = deps.thresholds ?? THRESHOLDS_V0;
  const now = deps.now ?? (() => new Date());
  const { storage } = deps;

  const thread = await storage.getOrCreateThread({ externalKey: input.externalKey, channel: input.channel });

  if (input.providerMessageId !== null) {
    const seen = await storage.findMessageByProviderId(input.channel, input.providerMessageId);
    if (seen !== null) {
      return {
        threadId: thread.id,
        phase: thread.phase,
        decision: { kind: "close", reasons: ["nothing_to_ask"] },
        reply: null,
        replySource: null,
        guardChecks: null,
        rejectedDraft: null,
        writerError: null,
        judgments: [],
        card: await storage.getScorecard(thread.id),
        rejectedEvidence: [],
        secondOpinionUsed: false,
        duplicate: true,
        thresholdsVersion: thresholds.version,
      crm: { attempted: false, ok: false, externalId: null, error: null },
      calendar: { attempted: false, ok: false, eventId: null, slot: null, basis: null, error: null },
      };
    }
  }

  const messageId = newMessageId();
  await storage.appendMessage({
    id: messageId,
    threadId: thread.id,
    sender: "lead",
    channel: input.channel,
    providerMessageId: input.providerMessageId,
    text: input.text,
    at: now().toISOString(),
  });

  const fresh = await storage.getThread(thread.id);
  const phase = fresh?.phase ?? thread.phase;
  if (automationHalted(phase)) {
    return {
      threadId: thread.id,
      phase,
      decision: { kind: "escalate", reasons: ["hard_rule_human_requested"] },
      reply: null,
      replySource: null,
      guardChecks: null,
      rejectedDraft: null,
      writerError: null,
      judgments: [],
      card: await storage.getScorecard(thread.id),
      rejectedEvidence: [],
      secondOpinionUsed: false,
      duplicate: false,
      thresholdsVersion: thresholds.version,
      crm: { attempted: false, ok: false, externalId: null, error: null },
      calendar: { attempted: false, ok: false, eventId: null, slot: null, basis: null, error: null },
    };
  }

  // The inbound message itself is a state-machine event (new -> qualifying).
  const afterInbound = advance(phase, { kind: "inbound_message" });
  if (afterInbound !== phase) await storage.setPhase(thread.id, afterInbound);

  const messages = await storage.listMessages(thread.id);
  const cardBefore = await storage.getScorecard(thread.id);
  const recent = lastMessages(messages, 6).map((m) => ({ sender: m.sender, text: m.text }));
  const state = buildJudgeState({
    messages: recent,
    leadText: input.text,
    pendingQuestion: pendingQuestionFor(cardBefore),
    business,
  });

  // Steps 3 and 4 (judge and extract) run in parallel.
  const seed = Math.abs(hashState(state).split("").reduce((a, c) => a + c.charCodeAt(0), 0));
  const [judgments, extraction] = await Promise.all([
    deps.judge.ask({ state, questions: QUALIFICATION_QUESTIONS, seed }),
    deps.writer.extract({ messageText: input.text, business }),
  ]);
  await storage.appendJudgments(thread.id, judgments);

  const reduced: ReduceResult = reduceScorecard({
    card: cardBefore,
    extraction,
    judgments,
    messageId,
    messageText: input.text,
    thresholds,
    business,
    now: now(),
  });
  await storage.saveScorecard(thread.id, reduced.card);

  let decision = decide({
    card: reduced.card,
    judgments,
    thresholds,
    draftGuardFailures: fresh?.draftGuardFailures ?? 0,
  });

  // Second-opinion cascade: a needed answer under its cutoff goes to an LLM
  // that never sees the decision model's answer.
  let secondOpinionUsed = false;
  if (deps.secondOpinion !== null) {
    const soResult = await runSecondOpinion(deps, state, decision, judgments, thresholds, seed);
    if (soResult !== null) {
      secondOpinionUsed = true;
      if (soResult.escalate) {
        decision = { kind: "escalate", reasons: ["low_confidence_second_opinion"] };
      } else if (soResult.overrideJudgments.length > 0) {
        const merged = mergeJudgments(judgments, soResult.overrideJudgments);
        await storage.appendJudgments(thread.id, soResult.overrideJudgments);
        decision = decide({
          card: reduced.card,
          judgments: merged,
          thresholds,
          draftGuardFailures: fresh?.draftGuardFailures ?? 0,
        });
      }
    }
  }

  // Tool outcomes for this turn. A tool failure never breaks the turn; it
  // is recorded here, not thrown.
  const crm: TurnTrace["crm"] = { attempted: false, ok: false, externalId: null, error: null };
  const calendar: TurnTrace["calendar"] = { attempted: false, ok: false, eventId: null, slot: null, basis: null, error: null };

  // Act on the decision. Words come from the writer and pass the guard.
  let reply: string | null = null;
  let replySource: TurnTrace["replySource"] = null;
  let guardChecks: GuardCheck[] | null = null;
  let rejectedDraft: string | null = null;
  let writerError: string | null = null;
  let event: "asked_question" | "offered_slots" | "slot_picked" | "escalated" | "quarantined" | "closed" | null = null;

  if (decision.kind === "ask") {
    const g = await guardedDraft(deps, thread.id, state, {
      intent: "ask",
      field: decision.field,
      recentMessages: state.recentMessages,
      business,
    });
    reply = g.text;
    replySource = g.source;
    guardChecks = g.checks;
    rejectedDraft = g.rejectedDraft;
    writerError = g.writerError;
    event = "asked_question";
  } else if (decision.kind === "book") {
    if (deps.calendar != null) {
      calendar.attempted = true;
      try {
        const offered = await deps.calendar.getAvailability({ now: now(), count: 3, timezone: input.timezone ?? "UTC" });
        const pick = resolvePickedSlotIndex(input.text, offered.map((s) => s.label));
        const slot = offered[pick.index];
        const booked = await deps.calendar.book({
          slot,
          leadKey: input.externalKey,
          summary: `Discovery call - ${input.externalKey}`,
        });
        calendar.ok = true;
        calendar.eventId = booked.eventId;
        calendar.slot = slot.label;
        calendar.basis = pick.basis;
      } catch (err) {
        calendar.error = err instanceof Error ? err.message : String(err);
      }
    }
    const g = await guardedDraft(deps, thread.id, state, {
      intent: "booked",
      recentMessages: state.recentMessages,
      business,
    });
    reply = g.text;
    replySource = g.source;
    guardChecks = g.checks;
    rejectedDraft = g.rejectedDraft;
    writerError = g.writerError;
    event = "slot_picked";
  } else if (decision.kind === "offer_slots") {
    let slots = nextSlots(now(), 3, input.timezone ?? "UTC");
    if (deps.calendar != null) {
      calendar.attempted = true;
      try {
        slots = (await deps.calendar.getAvailability({ now: now(), count: 3, timezone: input.timezone ?? "UTC" })).map(
          (s) => s.label,
        );
        calendar.ok = true;
      } catch (err) {
        // Availability failure never breaks the turn: static slots are used
        // and the error lands on the trace.
        calendar.error = err instanceof Error ? err.message : String(err);
      }
    }
    const g = await guardedDraft(deps, thread.id, state, {
      intent: "offer_slots",
      slots,
      recentMessages: state.recentMessages,
      business,
    });
    reply = g.text;
    replySource = g.source;
    guardChecks = g.checks;
    rejectedDraft = g.rejectedDraft;
    writerError = g.writerError;
    event = "offered_slots";
  } else if (decision.kind === "escalate") {
    // The draft goes to the human inbox for approval; it is NOT auto-sent.
    const note = await deps.writer.draft({ intent: "handoff_note", recentMessages: state.recentMessages, business });
    await storage.createDraft(thread.id, note);
    event = "escalated";
  } else if (decision.kind === "quarantine") {
    event = "quarantined";
  } else {
    reply = await deps.writer.draft({ intent: "close", recentMessages: state.recentMessages, business });
    event = "closed";
  }

  if (event !== null) {
    const next = advance(afterInbound, { kind: event });
    await storage.setPhase(thread.id, next);
  }

  if ((event === "closed" || event === "escalated") && deps.crm != null) {
    crm.attempted = true;
    try {
      const result = await deps.crm.syncLeadOutcome({
        externalKey: input.externalKey,
        channel: input.channel,
        outcome: event === "closed" ? "closed" : "escalated",
        card: reduced.card,
        lastLeadMessage: input.text,
      });
      crm.ok = true;
      crm.externalId = result.externalId;
    } catch (err) {
      crm.error = err instanceof Error ? err.message : String(err);
    }
  }

  if (reply !== null) {
    await storage.appendMessage({
      id: newMessageId(),
      threadId: thread.id,
      sender: "agent",
      channel: input.channel,
      providerMessageId: null,
      text: reply,
      at: now().toISOString(),
    });
  }

  await storage.appendDecision({
    id: newDecisionId(),
    threadId: thread.id,
    policyVersion: POLICY_VERSION,
    thresholdVersion: thresholds.version,
    judgmentIds: judgments.map((j) => j.id),
    action: decision.kind,
    reasons: decision.reasons,
    at: now().toISOString(),
  });

  const after = await storage.getThread(thread.id);
  return {
    threadId: thread.id,
    phase: after?.phase ?? afterInbound,
    decision,
    reply,
    replySource,
    guardChecks,
    rejectedDraft,
    writerError,
    judgments,
    card: reduced.card,
    rejectedEvidence: reduced.rejectedEvidence,
    secondOpinionUsed,
    duplicate: false,
    thresholdsVersion: thresholds.version,
    crm,
    calendar,
  };
}

async function guardedDraft(
  deps: OrchestratorDeps,
  threadId: ThreadId,
  state: JudgeState,
  draftInput: DraftInput,
): Promise<{ text: string; source: "draft" | "fallback_safe_line"; checks: GuardCheck[]; rejectedDraft: string | null; writerError: string | null }> {
  const thresholds = deps.thresholds ?? THRESHOLDS_V0;
  const safeLine = (error: string | null) => ({
    text: "Thanks for that. Let me check with the team and get right back to you.",
    source: "fallback_safe_line" as const,
    checks: [] as GuardCheck[],
    rejectedDraft: null as string | null,
    writerError: error,
  });
  let draft: string;
  try {
    draft = await deps.writer.draft(draftInput);
  } catch (e) {
    // Writer infrastructure failure is not a guard failure: safe line, no
    // counter bump, the next turn tries the writer again.
    return safeLine(e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200));
  }
  let checks: GuardCheck[] = [];
  for (let attempt = 0; attempt < thresholds.gates.maxDraftGuardFailures; attempt++) {
    const verdict = await checkDraft(deps.judge, draft, state, draftInput, thresholds);
    checks = verdict.checks;
    if (verdict.ok) {
      await deps.storage.resetDraftGuardFailures(threadId);
      return { text: draft, source: "draft", checks, rejectedDraft: null, writerError: null };
    }
    await deps.storage.bumpDraftGuardFailures(threadId);
    if (attempt + 1 < thresholds.gates.maxDraftGuardFailures) {
      try {
        draft = await deps.writer.draft(draftInput);
      } catch (e) {
        return safeLine(e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200));
      }
    }
  }
  // Guard keeps failing: the caller's next decide() will escalate on the
  // failure counter; for this turn fall back to a fixed safe line.
  return { ...safeLine(null), checks, rejectedDraft: draft };
}

async function checkDraft(
  judge: Judge,
  draft: string,
  state: JudgeState,
  draftInput: DraftInput,
  thresholds: ThresholdSet,
): Promise<{ ok: boolean; checks: GuardCheck[] }> {
  const guardState: JudgeState = {
    leadText: draft,
    recentMessages: state.recentMessages,
    pendingQuestion:
      draftInput.intent === "ask" && draftInput.field !== undefined
        ? `ask the lead: ${FIELD_QUESTIONS[draftInput.field]}`
        : draftInput.intent === "offer_slots"
          ? "offer the lead the meeting slots listed in the rubric"
          : draftInput.intent === "booked"
            ? "confirm the booking the lead just made and restate the meeting slot they picked"
          : null,
    rubric:
      `Knowledge base:\n${draftInput.business.knowledgeBase.join("\n")}` +
      (draftInput.intent === "offer_slots" && draftInput.slots !== undefined
        ? `\nSanctioned meeting slots (provided by the business, offer them verbatim):\n${draftInput.slots.join("\n")}`
        : ""),
  };
  const judgments = await judge.ask({ state: guardState, questions: GUARD_QUESTIONS, seed: 7 });
  const checks: GuardCheck[] = judgments.map((j) => {
    if (j.questionId === "guard_tone_ok") {
      const value = scoreExpectation(j);
      return { questionId: j.questionId, modelId: j.modelId, value, pass: value >= thresholds.gates.toneMin };
    }
    const value = noulYes(j);
    if (j.questionId === "guard_answers_pending") {
      // Polarity: this is the one guard question where a high yes is GOOD
      // (the draft addresses the step the state requires). Reject drafts
      // that drift or skip it; never treat being on-topic as a defect.
      return { questionId: j.questionId, modelId: j.modelId, value, pass: value >= thresholds.gates.guardOnTopicMin };
    }
    return { questionId: j.questionId, modelId: j.modelId, value, pass: value < thresholds.gates.hardRuleYes.cutoff };
  });
  return { ok: checks.every((c) => c.pass), checks };
}

interface SecondOpinionResult {
  escalate: boolean;
  overrideJudgments: Judgment[];
}

/**
 * Find judgments that gate the decision but sit under the second-opinion
 * cutoff, re-ask the LLM, and either accept its crossing answer or escalate
 * on disagreement.
 */
async function runSecondOpinion(
  deps: OrchestratorDeps,
  state: JudgeState,
  decision: Decision,
  judgments: readonly Judgment[],
  thresholds: ThresholdSet,
  seed: number,
): Promise<SecondOpinionResult | null> {
  const so = deps.secondOpinion;
  if (so === null) return null;
  const below = thresholds.gates.secondOpinionBelow;

  const candidates: string[] = [];
  // Re-ask whichever noul judgment gates the decision, when it sits near its
  // bar from either side: ready_to_book gates ask/offer/close, slot_picked
  // gates book.
  const gating: Record<string, { questionId: string; cutoff: number }> = {
    offer_slots: { questionId: "ready_to_book", cutoff: thresholds.gates.readyYes.cutoff },
    ask: { questionId: "ready_to_book", cutoff: thresholds.gates.readyYes.cutoff },
    close: { questionId: "ready_to_book", cutoff: thresholds.gates.readyYes.cutoff },
    book: { questionId: "slot_picked", cutoff: thresholds.gates.slotPickedYes.cutoff },
  };
  const gate = gating[decision.kind];
  if (gate !== undefined) {
    const j = judgments.find((x) => x.questionId === gate.questionId);
    if (j !== undefined) {
      const yes = noulYes(j);
      if (yes >= below && yes < gate.cutoff) candidates.push(gate.questionId);
    }
  }

  if (candidates.length === 0) return null;
  const questions = candidates.map((id) => getQuestion(id));
  const reJudged = await so.ask({ state, questions, seed: seed + 1 });
  const overrides: Judgment[] = [];
  for (const j of reJudged) {
    const original = judgments.find((x) => x.questionId === j.questionId);
    if (original === undefined) continue;
    if (original.answer.kind === "noul" && j.answer.kind === "noul") {
      const first = original.answer.yes;
      const second = j.answer.yes;
      const disagree = (first >= 0.5) !== (second >= 0.5);
      if (disagree || (second > 0.3 && second < 0.7)) {
        return { escalate: true, overrideJudgments: [] };
      }
      if (j.topProbability > original.topProbability) overrides.push(j);
    } else if (original.answer.kind === "choice" && j.answer.kind === "choice") {
      const a = choiceWinner(original);
      const b = choiceWinner(j);
      if (a.option !== b.option) return { escalate: true, overrideJudgments: [] };
    }
  }
  return { escalate: false, overrideJudgments: overrides };
}

function mergeJudgments(original: readonly Judgment[], overrides: readonly Judgment[]): Judgment[] {
  const byQuestion = new Map(overrides.map((j) => [j.questionId, j]));
  return original.map((j) => byQuestion.get(j.questionId) ?? j);
}
