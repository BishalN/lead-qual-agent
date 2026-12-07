# Observability (Langfuse)

Every turn and every LLM call is traced to Langfuse when `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` are set (env-gated; unset = tracing off, zero overhead). Source: `src/server/trace/langfuse.ts`, init in `src/instrumentation.ts`, flush in `src/app/api/demo/message/route.ts`.

## What a trace shows

- Root span `lead-turn` per message: input = lead text, output = decision/phase/reply/replySource, metadata = thresholdsVersion, secondOpinionUsed, guardChecks, rejectedDraft, scorecard, per-question judge latency.
- Child generations: `judge-questions` (llm/clef/jev backends), `extract`, `draft`, `llm-chat` fallback name; each with model, full prompt input, full response output, token usage, errors as ERROR level.
- Session = the lead's `externalKey` (the `?thread=` id on /demo), so one conversation's turns group together.

## Invariants

- Tracing never breaks a turn: init is env-gated, flush errors are swallowed, fn errors propagate unchanged (tests/trace.test.ts).
- No secrets in traces: only prompts, responses and metadata are recorded, never headers or keys.

## Verifying

- Without keys: `npm run test` (mock backends, tracing passthrough).
- With keys: send a turn via `control-app.mjs drive`, then open the Langfuse project -> Tracing -> `lead-turn` trace; generations nest under it; Sessions view groups by thread key.

## Structured extraction (Dec 7)

Extraction (`writer.extract`) returns typed fields, not loose phrases: budget {amount, period}, timeline {daysFromNow}, contact, authority {band}, each with an evidence quote. Code verifies quotes and does all banding (reduce.ts, business.ts bandBudget/bandTimelineDays). One retry on schema failure, then fields stay open. The mock judge/writer keep tiny regexes (src/server/mock/parse.ts) for offline dev only.
