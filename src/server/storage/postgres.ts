import { Pool } from "pg";
import { newDraftId, newLeadId, newThreadId, type MessageId, type ThreadId } from "../../core/ids";
import { emptyScorecard, type Scorecard } from "../../core/scorecard";
import type { Judgment } from "../../core/judgments";
import type { Channel, ThreadMessage } from "../../core/messages";
import type { ThreadPhase } from "../../core/thread";
import type { DecisionRecord, Draft, Lead, Storage, Thread, ThreadSummary } from "./port";

/**
 * Postgres storage adapter. Same Storage port as the in-memory adapter;
 * selected by DATABASE_URL. Serverless-safe: the pool is cached on
 * globalThis so warm invocations reuse connections.
 *
 * The DDL below is the executable copy of db/schema.sql; keep the two in
 * sync. Threads carry unique(lead_id) so concurrent first messages for the
 * same lead key resolve to one thread (ON CONFLICT re-select).
 */

const DDL = `
create table if not exists leads (
  id text primary key,
  external_key text not null,
  channel text not null,
  created_at timestamptz not null,
  unique (external_key, channel)
);
create table if not exists threads (
  id text primary key,
  lead_id text not null references leads (id),
  channel text not null,
  phase text not null,
  draft_guard_failures int not null default 0,
  human_assignee text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (lead_id)
);
create table if not exists messages (
  id text primary key,
  thread_id text not null references threads (id),
  sender text not null,
  channel text not null,
  provider_message_id text,
  text text not null,
  at timestamptz not null,
  unique (channel, provider_message_id)
);
create table if not exists scorecards (
  thread_id text primary key references threads (id),
  card jsonb not null
);
create table if not exists judgments (
  id text primary key,
  thread_id text not null references threads (id),
  question_id text not null,
  question_version int not null,
  model_id text not null,
  state_hash text not null,
  option_order_seed int not null,
  answer jsonb not null,
  top_probability real not null,
  margin real not null,
  latency_ms int not null,
  input_tokens int not null,
  at timestamptz not null
);
create table if not exists decisions (
  id text primary key,
  thread_id text not null references threads (id),
  policy_version text not null,
  threshold_version text not null,
  judgment_ids text[] not null,
  action text not null,
  reasons text[] not null,
  at timestamptz not null
);
create table if not exists drafts (
  id text primary key,
  thread_id text not null references threads (id),
  text text not null,
  status text not null,
  created_at timestamptz not null
);
`;

const globalKey = "__leadQualPgPool";
const g = globalThis as unknown as Record<string, Pool | undefined>;

interface ThreadRow {
  id: string;
  lead_id: string;
  channel: Channel;
  phase: ThreadPhase;
  draft_guard_failures: number;
  human_assignee: string | null;
  created_at: Date;
  updated_at: Date;
}

function toThread(r: ThreadRow): Thread {
  return {
    id: r.id as Thread["id"],
    leadId: r.lead_id as Thread["leadId"],
    channel: r.channel,
    phase: r.phase,
    draftGuardFailures: r.draft_guard_failures,
    humanAssignee: r.human_assignee,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

export function createPostgresStorage(databaseUrl: string): Storage {
  const pool = g[globalKey] ?? new Pool({ connectionString: databaseUrl, max: 3 });
  g[globalKey] = pool;
  let ready: Promise<void> | null = null;
  const ensure = (): Promise<void> => {
    ready ??= pool.query(DDL).then(() => undefined);
    return ready;
  };

  return {
    async getOrCreateThread({ externalKey, channel }) {
      await ensure();
      const now = new Date().toISOString();
      const leadId = newLeadId();
      const lead = await pool.query<Lead>(
        `insert into leads (id, external_key, channel, created_at) values ($1,$2,$3,$4)
         on conflict (external_key, channel) do update set external_key = excluded.external_key
         returning id, external_key as "externalKey", channel, created_at as "createdAt"`,
        [leadId, externalKey, channel, now],
      );
      const leadRow = lead.rows[0]!;
      const existing = await pool.query<ThreadRow>(`select * from threads where lead_id = $1`, [leadRow.id]);
      if (existing.rows[0] !== undefined) return toThread(existing.rows[0]);
      const threadId = newThreadId();
      await pool.query(
        `insert into threads (id, lead_id, channel, phase, draft_guard_failures, human_assignee, created_at, updated_at)
         values ($1,$2,$3,'qualifying',0,null,$4,$4) on conflict (lead_id) do nothing`,
        [threadId, leadRow.id, channel, now],
      );
      const reread = await pool.query<ThreadRow>(`select * from threads where lead_id = $1`, [leadRow.id]);
      return toThread(reread.rows[0]!);
    },

    async getThread(id) {
      await ensure();
      const r = await pool.query<ThreadRow>(`select * from threads where id = $1`, [id]);
      return r.rows[0] === undefined ? null : toThread(r.rows[0]);
    },

    async setPhase(id, phase) {
      await ensure();
      await pool.query(`update threads set phase = $2, updated_at = now() where id = $1`, [id, phase]);
    },

    async setHumanAssignee(id, assignee) {
      await ensure();
      await pool.query(`update threads set human_assignee = $2, updated_at = now() where id = $1`, [id, assignee]);
    },

    async bumpDraftGuardFailures(id) {
      await ensure();
      const r = await pool.query<{ draft_guard_failures: number }>(
        `update threads set draft_guard_failures = draft_guard_failures + 1, updated_at = now() where id = $1 returning draft_guard_failures`,
        [id],
      );
      return r.rows[0]!.draft_guard_failures;
    },

    async resetDraftGuardFailures(id) {
      await ensure();
      await pool.query(`update threads set draft_guard_failures = 0, updated_at = now() where id = $1`, [id]);
    },

    async appendMessage(msg) {
      await ensure();
      const r = await pool.query(
        `insert into messages (id, thread_id, sender, channel, provider_message_id, text, at)
         values ($1,$2,$3,$4,$5,$6,$7) on conflict (channel, provider_message_id) do nothing returning id`,
        [msg.id, msg.threadId, msg.sender, msg.channel, msg.providerMessageId, msg.text, msg.at],
      );
      return { duplicate: r.rowCount === 0 };
    },

    async listMessages(threadId) {
      await ensure();
      const r = await pool.query(
        `select id, thread_id as "threadId", sender, channel, provider_message_id as "providerMessageId", text,
                to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at
         from messages where thread_id = $1 order by at, id`,
        [threadId],
      );
      return r.rows as ThreadMessage[];
    },

    async findMessageByProviderId(channel, providerMessageId) {
      await ensure();
      const r = await pool.query<{ id: string }>(
        `select id from messages where channel = $1 and provider_message_id = $2`,
        [channel, providerMessageId],
      );
      return (r.rows[0]?.id as MessageId | undefined) ?? null;
    },

    async getScorecard(threadId) {
      await ensure();
      const r = await pool.query<{ card: Scorecard }>(`select card from scorecards where thread_id = $1`, [threadId]);
      return r.rows[0]?.card ?? emptyScorecard();
    },

    async saveScorecard(threadId, card) {
      await ensure();
      await pool.query(
        `insert into scorecards (thread_id, card) values ($1,$2)
         on conflict (thread_id) do update set card = excluded.card`,
        [threadId, JSON.stringify(card)],
      );
    },

    async appendJudgments(threadId, judgments) {
      await ensure();
      for (const j of judgments) {
        await pool.query(
          `insert into judgments (id, thread_id, question_id, question_version, model_id, state_hash, option_order_seed,
                                  answer, top_probability, margin, latency_ms, input_tokens, at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict (id) do nothing`,
          [j.id, threadId, j.questionId, j.questionVersion, j.modelId, j.stateHash, j.optionOrderSeed,
           JSON.stringify(j.answer), j.topProbability, j.margin, j.latencyMs, j.inputTokens, j.at],
        );
      }
    },

    async listJudgments(threadId) {
      await ensure();
      const r = await pool.query(
        `select id, question_id as "questionId", question_version as "questionVersion", model_id as "modelId",
                state_hash as "stateHash", option_order_seed as "optionOrderSeed", answer,
                top_probability as "topProbability", margin, latency_ms as "latencyMs", input_tokens as "inputTokens",
                to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at
         from judgments where thread_id = $1 order by at, id`,
        [threadId],
      );
      return r.rows as Judgment[];
    },

    async appendDecision(record) {
      await ensure();
      await pool.query(
        `insert into decisions (id, thread_id, policy_version, threshold_version, judgment_ids, action, reasons, at)
         values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [record.id, record.threadId, record.policyVersion, record.thresholdVersion,
         [...record.judgmentIds], record.action, [...record.reasons], record.at],
      );
    },

    async listDecisions(threadId) {
      await ensure();
      const r = await pool.query(
        `select id, thread_id as "threadId", policy_version as "policyVersion", threshold_version as "thresholdVersion",
                judgment_ids as "judgmentIds", action, reasons,
                to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at
         from decisions where thread_id = $1 order by at, id`,
        [threadId],
      );
      return r.rows as DecisionRecord[];
    },

    async createDraft(threadId, text) {
      await ensure();
      const draft: Draft = { id: newDraftId(), threadId, text, status: "pending", createdAt: new Date().toISOString() };
      await pool.query(
        `insert into drafts (id, thread_id, text, status, created_at) values ($1,$2,$3,$4,$5)`,
        [draft.id, threadId, text, draft.status, draft.createdAt],
      );
      return draft;
    },

    async updateDraft(id, status) {
      await ensure();
      await pool.query(`update drafts set status = $2 where id = $1`, [id, status]);
    },

    async listDrafts(threadId) {
      await ensure();
      const r = await pool.query(
        `select id, thread_id as "threadId", text, status,
                to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "createdAt"
         from drafts where thread_id = $1 order by created_at, id`,
        [threadId],
      );
      return r.rows as Draft[];
    },

    async listThreads() {
      await ensure();
      const r = await pool.query(
        `select t.*, l.external_key as lead_key,
                (select text from messages m where m.thread_id = t.id order by at desc, id desc limit 1) as last_message,
                (select to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') from messages m where m.thread_id = t.id order by at desc, id desc limit 1) as last_at,
                (select count(*)::int from drafts d where d.thread_id = t.id and d.status = 'pending') as open_drafts,
                (select json_build_object(
                   'id', dc.id, 'threadId', dc.thread_id, 'policyVersion', dc.policy_version,
                   'thresholdVersion', dc.threshold_version, 'judgmentIds', dc.judgment_ids,
                   'action', dc.action, 'reasons', dc.reasons,
                   'at', to_char(dc.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
                 from decisions dc where dc.thread_id = t.id order by at desc, id desc limit 1) as last_decision
         from threads t join leads l on l.id = t.lead_id order by t.updated_at desc`,
      );
      return r.rows.map((row: ThreadRow & { lead_key: string; last_message: string | null; last_at: string | null; open_drafts: number; last_decision: DecisionRecord | null }): ThreadSummary => ({
        thread: toThread(row),
        leadKey: row.lead_key,
        lastMessage: row.last_message,
        lastAt: row.last_at,
        openDrafts: row.open_drafts,
        lastDecision: row.last_decision,
      }));
    },
  };
}
