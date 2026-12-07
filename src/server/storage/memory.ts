import { newDecisionId, newDraftId, newLeadId, newThreadId, type LeadId, type MessageId, type ThreadId } from "../../core/ids";
import { emptyScorecard, type Scorecard } from "../../core/scorecard";
import type { Judgment } from "../../core/judgments";
import type { ThreadMessage } from "../../core/messages";
import type { ThreadPhase } from "../../core/thread";
import type { DecisionRecord, Draft, Lead, Storage, Thread, ThreadSummary } from "./port";

/**
 * In-memory storage. Process-local: on a serverless deploy each instance has
 * its own, which the README calls out. The Postgres adapter replaces this
 * behind the same port.
 */

interface MemoryState {
  leadsByKey: Map<string, Lead>;
  threads: Map<ThreadId, Thread>;
  threadByLeadKey: Map<string, ThreadId>;
  messages: Map<ThreadId, ThreadMessage[]>;
  providerIndex: Map<string, MessageId>;
  scorecards: Map<ThreadId, Scorecard>;
  judgments: Map<ThreadId, Judgment[]>;
  decisions: Map<ThreadId, DecisionRecord[]>;
  drafts: Map<ThreadId, Draft[]>;
}

function freshState(): MemoryState {
  return {
    leadsByKey: new Map(),
    threads: new Map(),
    threadByLeadKey: new Map(),
    messages: new Map(),
    providerIndex: new Map(),
    scorecards: new Map(),
    judgments: new Map(),
    decisions: new Map(),
    drafts: new Map(),
  };
}

const globalKey = "__leadQualMemoryState";
const g = globalThis as unknown as Record<string, MemoryState | undefined>;

export function createMemoryStorage(): Storage {
  const state = g[globalKey] ?? freshState();
  g[globalKey] = state;

  const getThreadOrThrow = (id: ThreadId): Thread => {
    const t = state.threads.get(id);
    if (t === undefined) throw new Error(`unknown thread ${id}`);
    return t;
  };

  return {
    async getOrCreateThread({ externalKey, channel }) {
      const key = `${channel}:${externalKey}`;
      const existingId = state.threadByLeadKey.get(key);
      if (existingId !== undefined) return getThreadOrThrow(existingId);
      const now = new Date().toISOString();
      const lead: Lead = { id: newLeadId(), externalKey, channel, createdAt: now };
      const thread: Thread = {
        id: newThreadId(),
        leadId: lead.id,
        channel,
        phase: "new",
        draftGuardFailures: 0,
        humanAssignee: null,
        createdAt: now,
        updatedAt: now,
      };
      state.leadsByKey.set(key, lead);
      state.threads.set(thread.id, thread);
      state.threadByLeadKey.set(key, thread.id);
      return thread;
    },

    async getThread(id) {
      return state.threads.get(id) ?? null;
    },

    async setPhase(id, phase: ThreadPhase) {
      const t = getThreadOrThrow(id);
      t.phase = phase;
      t.updatedAt = new Date().toISOString();
    },

    async setHumanAssignee(id, assignee) {
      const t = getThreadOrThrow(id);
      t.humanAssignee = assignee;
      t.updatedAt = new Date().toISOString();
    },

    async bumpDraftGuardFailures(id) {
      const t = getThreadOrThrow(id);
      t.draftGuardFailures += 1;
      return t.draftGuardFailures;
    },

    async resetDraftGuardFailures(id) {
      const t = getThreadOrThrow(id);
      t.draftGuardFailures = 0;
    },

    async appendMessage(msg) {
      if (msg.providerMessageId !== null) {
        const k = `${msg.channel}:${msg.providerMessageId}`;
        if (state.providerIndex.has(k)) return { duplicate: true };
        state.providerIndex.set(k, msg.id);
      }
      const list = state.messages.get(msg.threadId) ?? [];
      list.push(msg);
      state.messages.set(msg.threadId, list);
      return { duplicate: false };
    },

    async listMessages(threadId) {
      return state.messages.get(threadId) ?? [];
    },

    async findMessageByProviderId(channel, providerMessageId) {
      return state.providerIndex.get(`${channel}:${providerMessageId}`) ?? null;
    },

    async getScorecard(threadId) {
      return state.scorecards.get(threadId) ?? emptyScorecard();
    },

    async saveScorecard(threadId, card) {
      state.scorecards.set(threadId, card);
    },

    async appendJudgments(threadId, judgments) {
      const list = state.judgments.get(threadId) ?? [];
      list.push(...judgments);
      state.judgments.set(threadId, list);
    },

    async listJudgments(threadId) {
      return state.judgments.get(threadId) ?? [];
    },

    async appendDecision(record) {
      const list = state.decisions.get(record.threadId) ?? [];
      list.push(record);
      state.decisions.set(record.threadId, list);
    },

    async listDecisions(threadId) {
      return state.decisions.get(threadId) ?? [];
    },

    async createDraft(threadId, text) {
      const draft: Draft = {
        id: newDraftId(),
        threadId,
        text,
        status: "pending",
        createdAt: new Date().toISOString(),
      };
      const list = state.drafts.get(threadId) ?? [];
      list.push(draft);
      state.drafts.set(threadId, list);
      return draft;
    },

    async updateDraft(id, status) {
      for (const list of state.drafts.values()) {
        const d = list.find((x) => x.id === id);
        if (d !== undefined) {
          d.status = status;
          return;
        }
      }
      throw new Error(`unknown draft ${id}`);
    },

    async listDrafts(threadId) {
      return state.drafts.get(threadId) ?? [];
    },

    async listThreads() {
      const summaries: ThreadSummary[] = [];
      for (const t of state.threads.values()) {
        const msgs = state.messages.get(t.id) ?? [];
        const last = msgs[msgs.length - 1];
        const drafts = (state.drafts.get(t.id) ?? []).filter((d) => d.status === "pending");
        const decisions = state.decisions.get(t.id) ?? [];
        const leadKey = [...state.leadsByKey.entries()].find(([, l]) => l.id === t.leadId)?.[0] ?? "";
        summaries.push({
          thread: t,
          leadKey,
          lastMessage: last?.text ?? null,
          lastAt: last?.at ?? null,
          openDrafts: drafts.length,
          lastDecision: decisions[decisions.length - 1] ?? null,
        });
      }
      summaries.sort((a, b) => (b.lastAt ?? "").localeCompare(a.lastAt ?? ""));
      return summaries;
    },
  };
}

export function resetMemoryStorageForTests(): void {
  g[globalKey] = freshState();
}

export type { LeadId };
