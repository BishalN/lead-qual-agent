import type { DecisionId, DraftId, LeadId, MessageId, ThreadId } from "../../core/ids";
import type { Judgment } from "../../core/judgments";
import type { ThreadMessage } from "../../core/messages";
import type { Decision } from "../../core/policy";
import type { Scorecard } from "../../core/scorecard";
import type { ThreadPhase } from "../../core/thread";

/**
 * The storage port. The only persistent-state boundary in the system.
 * In-memory now; the Postgres adapter (schema.sql) implements the same
 * surface and is selected by DATABASE_URL in a later milestone.
 */

export interface Lead {
  id: LeadId;
  externalKey: string;
  channel: ThreadMessage["channel"];
  createdAt: string;
}

export interface Thread {
  id: ThreadId;
  leadId: LeadId;
  channel: ThreadMessage["channel"];
  phase: ThreadPhase;
  draftGuardFailures: number;
  humanAssignee: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DecisionRecord {
  id: DecisionId;
  threadId: ThreadId;
  policyVersion: string;
  thresholdVersion: string;
  judgmentIds: readonly string[];
  action: Decision["kind"];
  reasons: readonly string[];
  at: string;
}

export interface Draft {
  id: DraftId;
  threadId: ThreadId;
  text: string;
  status: "pending" | "approved" | "rejected" | "sent";
  createdAt: string;
}

export interface ThreadSummary {
  thread: Thread;
  leadKey: string;
  lastMessage: string | null;
  lastAt: string | null;
  openDrafts: number;
  lastDecision: DecisionRecord | null;
}

export interface Storage {
  getOrCreateThread(input: { externalKey: string; channel: ThreadMessage["channel"] }): Promise<Thread>;
  getThread(id: ThreadId): Promise<Thread | null>;
  setPhase(id: ThreadId, phase: ThreadPhase): Promise<void>;
  setHumanAssignee(id: ThreadId, assignee: string | null): Promise<void>;
  bumpDraftGuardFailures(id: ThreadId): Promise<number>;
  resetDraftGuardFailures(id: ThreadId): Promise<void>;

  appendMessage(msg: ThreadMessage): Promise<{ duplicate: boolean }>;
  listMessages(threadId: ThreadId): Promise<ThreadMessage[]>;
  findMessageByProviderId(channel: ThreadMessage["channel"], providerMessageId: string): Promise<MessageId | null>;

  getScorecard(threadId: ThreadId): Promise<Scorecard>;
  saveScorecard(threadId: ThreadId, card: Scorecard): Promise<void>;

  appendJudgments(threadId: ThreadId, judgments: readonly Judgment[]): Promise<void>;
  listJudgments(threadId: ThreadId): Promise<Judgment[]>;

  appendDecision(record: DecisionRecord): Promise<void>;
  listDecisions(threadId: ThreadId): Promise<DecisionRecord[]>;

  createDraft(threadId: ThreadId, text: string): Promise<Draft>;
  updateDraft(id: DraftId, status: Draft["status"]): Promise<void>;
  listDrafts(threadId: ThreadId): Promise<Draft[]>;

  listThreads(): Promise<ThreadSummary[]>;
}
