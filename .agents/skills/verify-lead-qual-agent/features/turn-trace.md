# Turn trace

The "Show turn trace" disclosure under each agent reply: decision kind and reason, judge backend and latency, draft provenance (`replySource`), per-question guard verdicts, rejected draft when the guard fell back, writer errors when they occur.

## Sub-features

- None; single disclosure per reply.

## How to get to it (user POV)

Send any message in `/demo`, then click "Show turn trace" under the agent's reply. It is closed by default and never opens or closes on its own; only the user toggles it.

## Driving it with control-app

- UI path only: after a turn completes, click the `Show turn trace` trigger and screenshot the open state. The API path exposes the same data (`guardChecks`, `replySource`, `rejectedDraft`, `writerError` fields on the response).

## Gotchas

- It must never auto-open when a turn finishes (that was a fixed regression: flicker). Proof of a turn completing is a screenshot with the trace still closed, then a second screenshot after a user click.
- Trace content must come from the response payload only; nothing in the UI may invent reasoning text.
