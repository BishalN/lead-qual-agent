import { createHmac, timingSafeEqual } from "node:crypto";
import type { ChannelSender, InboundMessage } from "./port";

/**
 * WhatsApp Cloud API adapter.
 *
 * Inbound: Meta POSTs webhook payloads shaped as
 * entry[].changes[].value.messages[]. We only handle text messages; status
 * callbacks (sent/delivered/read receipts) and non-text messages are
 * ignored. Each message becomes a normalized InboundMessage keyed by the
 * sender's E.164 number, with the provider message id (wamid) for dedupe.
 *
 * Outbound: POST /{phone-number-id}/messages on the Graph API. Free-form
 * text is only allowed within 24h of the lead's last message; this agent
 * always replies within the same turn, so it never needs templates.
 *
 * Security: every POST is verified with the X-Hub-Signature-256 HMAC-SHA256
 * of the raw body against the app secret before parsing.
 */

export function verifyWhatsAppSignature(input: {
  rawBody: string;
  signatureHeader: string | null;
  appSecret: string;
}): boolean {
  const { rawBody, signatureHeader, appSecret } = input;
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const given = signatureHeader.slice("sha256=".length);
  if (expected.length !== given.length) return false;
  return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(given, "utf8"));
}

interface WaTextMessage {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
}

interface WaChangeValue {
  messages?: WaTextMessage[];
}

export function parseWhatsAppInbound(payload: unknown): InboundMessage[] {
  const out: InboundMessage[] = [];
  if (typeof payload !== "object" || payload === null) return out;
  const entries = (payload as { entry?: unknown[] }).entry;
  if (!Array.isArray(entries)) return out;
  for (const entry of entries) {
    const changes = (entry as { changes?: { value?: WaChangeValue }[] } | null)?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const messages = change?.value?.messages;
      if (!Array.isArray(messages)) continue;
      for (const msg of messages) {
        if (msg.type !== "text") continue;
        const body = msg.text?.body?.trim();
        if (!msg.id || !msg.from || !body) continue;
        const from = msg.from.startsWith("+") ? msg.from : `+${msg.from}`;
        out.push({
          externalKey: `whatsapp:${from}`,
          text: body,
          providerMessageId: msg.id,
        });
      }
    }
  }
  return out;
}

export function createWhatsAppSender(input: { accessToken: string; phoneNumberId: string }): ChannelSender {
  const url = `https://graph.facebook.com/v21.0/${input.phoneNumberId}/messages`;
  return {
    async send({ to, text }) {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: to.replace(/^\+/, ""),
          type: "text",
          text: { body: text },
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`WhatsApp send failed ${res.status}: ${body.slice(0, 300)}`);
      }
    },
  };
}

/**
 * Mock sender for WHATSAPP_MOCK mode: no Meta calls, the reply is still
 * persisted as the thread's agent message by handleTurn, so the full
 * WhatsApp pipeline is exercised end to end and the "sent" text is visible
 * in the inbox UI.
 */
export function createMockWhatsAppSender(): ChannelSender {
  return {
    async send({ to, text }) {
      console.log(`[whatsapp-mock] -> ${to}: ${text.slice(0, 120)}`);
    },
  };
}
