# Demo chat

The lead-facing chat at `/demo`: a visitor plays the lead writing to Northwind Automation (fictional AI consultancy), and the agent qualifies them across turns (budget, timeline, authority, need), ending in a booked call, an escalation, or a quarantine.

## Sub-features

- Suggestion chips for a first message; free-text composer
- In-flight loading line while the turn runs (one of several rotating honest variants)
- System notices for escalation and quarantine states
- Scorecard and judgments panels (right side) reflecting the live thread state

## How to get to it (user POV)

Home page -> Demo, or directly `/demo`. Thread identity lives in the URL (`?thread=<uuid>`, via nuqs): a reload keeps the conversation, a URL without the param starts a brand-new lead. No localStorage is used for this state.

## Driving it with control-app

- Backend path: `node scripts/control-app.mjs drive --key verify-<ts> --text "Hi, we want to automate invoice processing"` and continue with follow-up texts on the same key. Proof of a healthy turn: `replySource: "draft"`, `guardFails: []`, decision kind consistent with the conversation state (`ask` while fields are open, `offer_slots` once budget/timeline/authority are in and the lead asks to book).
- UI path: headless Chromium, fill `textarea`, submit with `Enter`, wait for re-enable, screenshot. Loading line visible mid-turn.

## Gotchas

- Judge output is non-deterministic; prove behavior with the evidence file from the run, not memory of an earlier run.
- The submit button locator is unreliable in automation; always send with `Enter`.
- After `offer_slots`, a message that picks an offered slot must end in decision `book` and phase `booked` with a confirmation reply; a re-offer of slots in reply to a clear pick is a regression. Asking for a different time than offered is NOT a pick and may re-offer.
