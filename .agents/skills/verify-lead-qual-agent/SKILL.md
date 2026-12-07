---
name: verify-lead-qual-agent
description: "Drive the lead-qual-agent app (Next.js on Vercel; chat UI at /demo, review inbox at /inbox, chat API at /api/demo/message) the way a user does and capture proof of behavior. Reach for it whenever a change must be shown to work, not just to build."
---

# Verify lead-qual-agent

Scripted control of the real app. Helper CLI: `scripts/control-app.mjs` (node, no dependencies, JSON output, `--help` for subcommands). Read the feature map in `features/` before driving; it lists every user-facing entry point and what proves each works.

## Launch

There is no local launch requirement for routine verification: production at `https://lead-qual-agent.vercel.app` is the canonical instance and Vercel auto-deploys every push to main. To verify code that is not yet deployed, run `npm run dev` (needs `.env.local` with DATABASE_URL, MODEL_API_KEY, JUDGE/WRITER backend vars) and pass `--base http://localhost:3000` to every command. Ready means `doctor` returns ok:true, not merely that a process answers.

## Doctor

`node scripts/control-app.mjs doctor [--base URL]` — read-only. GETs /demo and /inbox, expects 200. Run this first whenever anything looks off; if it fails, check the Vercel deploy status before driving.

## Drive

Two surfaces, both real user paths:

- **Chat turn (API path):** `node scripts/control-app.mjs drive --base URL --key EXTERNAL_KEY --text "MESSAGE"`. EXTERNAL_KEY is the lead identity: a fresh key starts a new conversation, a reused key appends a turn. Reports decision, phase, replySource (`draft` means the writer's text passed the guard and was sent; anything else means fallback), failing guard checks, and the reply. A clean-turn proof requires `replySource: "draft"` and `guardFails: []`.
- **Chat UI (browser path):** drive the production UI with headless Chromium (Playwright). Load `/demo`, fill the `textarea`, submit with `Enter` (the submit button locator is unreliable), wait for the textarea to re-enable (busy finished), then screenshot. A fresh browser context with cleared localStorage starts a fresh thread. Record video via `recordVideo` on the browser context when motion proof is needed; convert webm to mp4 with `ffmpeg -c:v libx264 -crf 28 -movflags +faststart` for sharing.

## Evidence

Capture every proof run into `.verify/evidence/` (gitignored; survives cleanup): JSON from `drive` (use `tee`), screenshots and videos from UI runs. Proof standards: exercise the real user path (POST /api/demo/message or the real UI), never internal setters or test-only endpoints; capture the action and the resulting state (a turn's reply plus its decision/trace, not just a final screen); verify side effects where the feature has them (escalated/quarantined threads appear in /inbox). Judge output is non-deterministic; a behavior claim needs the evidence attached, not a recollection of a past run.

## Cleanup

API drives create threads keyed by EXTERNAL_KEY; use throwaway `verify-*` keys so they are identifiable, and leave them (they are the evidence trail). Browser runs: close the browser context you created; never kill processes by name. Evidence in `.verify/evidence/` is never cleanup.

## Helpers

- `scripts/control-app.mjs` — see `--help`. Destructive-free: `doctor` is read-only; `drive` appends one turn to the named thread and says so in its help.
