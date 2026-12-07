# Review inbox

The human queue at `/inbox`: threads the agent escalated (lead asked for a human, or repeated guard failure) or quarantined (injection attempt, do-not-contact) wait here for a person.

## Sub-features

- Thread list with state badges; per-thread detail view.
- Pending draft actions: `Approve and send` (sends the draft into the thread) and `Reject` (marks the draft rejected, nothing sent).

## How to get to it (user POV)

Home page -> Inbox, or directly `/inbox`.

## Driving it with control-app

- Produce a thread that lands here via the API path: `drive --key verify-<ts> --text "Can I talk to a real person please?"` (escalate) or an injection attempt (quarantine). Then load `/inbox` in the browser path and screenshot the thread present with the right state.

## Gotchas

- Escalate and quarantine are distinct end states with different copy; a proof must show the correct one, not just "a non-reply".
