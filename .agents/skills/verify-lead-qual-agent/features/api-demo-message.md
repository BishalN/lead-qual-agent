# Demo message API

`POST /api/demo/message` — body `{ externalKey, text, timezone }`. Every chat turn, from any surface, goes through this route. `externalKey` is the lead identity: new key, new thread.

## Sub-features

- Decision kinds: `ask`, `offer_slots`, `book` (lead picked an offered slot; phase becomes `booked`), `escalate`, `quarantine`, `close`.
- Turn response carries: decision `{ kind, reason }`, phase, reply, `replySource`, `guardChecks` (per-question pass/fail with values), and on fallback `rejectedDraft`; on writer failure `writerError`.

## How to get to it (user POV)

Not directly user-visible; reached through the demo chat UI.

## Driving it with control-app

- `node scripts/control-app.mjs drive --base URL --key K --text "..."` (see `features/demo-chat.md` for healthy-turn proof bars). `doctor` first if anything looks off.

## Gotchas

- Not idempotent: every call appends a turn. Use fresh `verify-*` keys.
- A writer or judge failure must surface in the response fields, not a 500; a 500 here is itself a failed proof.
