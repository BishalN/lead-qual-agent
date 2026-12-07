# WhatsApp channel

The first real channel behind the channel port (`src/server/channels/port.ts`). The orchestrator stays channel-agnostic: adapters normalize inbound webhooks into `{ externalKey, text, providerMessageId }` and expose a `send` for the reply.

## How it works

- **Inbound**: Meta POSTs to `/api/webhooks/whatsapp`. The X-Hub-Signature-256 HMAC-SHA256 of the raw body is verified against the app secret before parsing. The route acks 200 immediately and processes in `after()`, so Meta never retries on our latency; the provider message id (wamid) makes duplicate deliveries no-ops through the existing storage dedupe.
- **Identity**: `externalKey = whatsapp:+<E.164 number>`, so one phone number maps to one thread, fully separate from web-demo threads.
- **Turn**: same `handleTurn` pipeline as the web demo - judge, extract, policy, writer, guard, ledger. Nothing in the core changed.
- **Outbound**: the turn's reply is sent via the Graph API `POST /{phone-number-id}/messages`. Free-form text is allowed within 24h of the lead's last message; this agent always replies within the turn, so no templates are needed.
- **Observability**: the turn lands in Langfuse like any other, session keyed by the WhatsApp thread.

## Setup

Env vars (all four required, route returns 503 until set):

| Var | What |
| --- | --- |
| `WHATSAPP_VERIFY_TOKEN` | Random string you choose; paste the same value into Meta's webhook config |
| `WHATSAPP_APP_SECRET` | Meta app secret, used to verify webhook signatures |
| `WHATSAPP_ACCESS_TOKEN` | WhatsApp Cloud API token (system-user token for production) |
| `WHATSAPP_PHONE_NUMBER_ID` | The phone number id from the WhatsApp app dashboard |

Then in the Meta app dashboard: WhatsApp > Configuration > add the webhook URL `https://<host>/api/webhooks/whatsapp`, paste the verify token, subscribe to the `messages` field.
