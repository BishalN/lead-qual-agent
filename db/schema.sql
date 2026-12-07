-- Postgres schema for the storage adapter, selected by DATABASE_URL.
-- src/server/storage/postgres.ts embeds an executable copy of this DDL;
-- keep the two in sync.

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

-- Append-only ledgers. Never update, never delete.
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
