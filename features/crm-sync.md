# CRM sync (tool port)

Tools are deterministic code the orchestrator calls when policy decides; the LLM never invokes them. The CRM is the first tool behind `src/server/tools/port.ts`.

## How it works

- When a thread resolves (decision `close` or `escalate`), the orchestrator calls `crm.syncLeadOutcome` with the external key, channel, outcome, the full scorecard and the lead's last message.
- A CRM failure never breaks the turn: the error is recorded on the turn trace (`crm: { attempted, ok, externalId, error }`) and the reply still goes out.
- Backends via `CRM_BACKEND`: `none` (default), `mock` (recorded no-op for the demo), `hubspot` (requires `HUBSPOT_ACCESS_TOKEN`).

## HubSpot

`src/server/tools/hubspot.ts` upserts a contact keyed by the custom property `leadqual_external_key` (create it once under Settings > Properties), sets the qualification bands as `leadqual_*` properties, maps a filled contact field to email/phone, and attaches a note with the outcome, evidence quotes and the last message.

## Mock channel mode

`WHATSAPP_MOCK=true` lets the WhatsApp webhook run without Meta credentials: signature verification is skipped and replies go to a no-op sender (the reply is still persisted as the thread's agent message and visible in the inbox). Demo-only; the real adapter config takes precedence when present.
