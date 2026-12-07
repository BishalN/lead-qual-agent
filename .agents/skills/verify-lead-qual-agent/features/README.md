# Feature map: lead-qual-agent

Every user-facing feature, from the user's point of view. Read the relevant file before driving the app. Keep this map honest as features change (see pstack `/maintain-verification-skill`).

| Feature | What it is | File |
| --- | --- | --- |
| Demo chat | Lead-facing chat at /demo that qualifies the lead turn by turn | [demo-chat.md](demo-chat.md) |
| Turn trace | Per-turn reasoning disclosure under each agent reply | [turn-trace.md](turn-trace.md) |
| Review inbox | Human queue at /inbox for escalated and quarantined threads | [inbox-review.md](inbox-review.md) |
| Demo message API | POST /api/demo/message, the backend every chat turn goes through | [api-demo-message.md](api-demo-message.md) |
