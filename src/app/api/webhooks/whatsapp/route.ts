import { after, NextResponse } from "next/server";
import { getConfig } from "@/server/config";
import { handleTurn } from "@/server/orchestrator";
import { makeCalendar, makeCrm, makeJudge, makeSecondOpinion, makeWriter } from "@/server/factory";
import { makeStorage } from "@/server/storage/make";
import { flushTraces } from "@/server/trace/langfuse";
import {
  createMockWhatsAppSender,
  createWhatsAppSender,
  parseWhatsAppInbound,
  verifyWhatsAppSignature,
} from "@/server/channels/whatsapp";

/**
 * WhatsApp Cloud API webhook.
 *
 * GET: Meta's one-time endpoint verification (hub.challenge echo).
 * POST: inbound messages. Signature is verified against the raw body before
 * anything is parsed. We ack 200 immediately and process in `after()` so
 * Meta never retries on our latency; provider message ids make retries and
 * duplicate deliveries no-ops via storage dedupe.
 */

function whatsappConfig() {
  const cfg = getConfig();
  const { WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID } = cfg;
  if (!WHATSAPP_VERIFY_TOKEN || !WHATSAPP_APP_SECRET || !WHATSAPP_ACCESS_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) {
    return null;
  }
  return {
    verifyToken: WHATSAPP_VERIFY_TOKEN,
    appSecret: WHATSAPP_APP_SECRET,
    accessToken: WHATSAPP_ACCESS_TOKEN,
    phoneNumberId: WHATSAPP_PHONE_NUMBER_ID,
  };
}

export async function GET(req: Request) {
  const cfg = whatsappConfig();
  if (!cfg) return NextResponse.json({ error: "whatsapp not configured" }, { status: 503 });
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (mode === "subscribe" && token === cfg.verifyToken && challenge) {
    return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return NextResponse.json({ error: "verification failed" }, { status: 403 });
}

export async function POST(req: Request) {
  const cfg = whatsappConfig();
  const mockMode = getConfig().WHATSAPP_MOCK === "true";
  if (!cfg && !mockMode) return NextResponse.json({ error: "whatsapp not configured" }, { status: 503 });
  const rawBody = await req.text();
  if (cfg) {
    const signature = req.headers.get("x-hub-signature-256");
    if (!verifyWhatsAppSignature({ rawBody, signatureHeader: signature, appSecret: cfg.appSecret })) {
      return NextResponse.json({ error: "bad signature" }, { status: 401 });
    }
  }
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const inbound = parseWhatsAppInbound(payload);
  if (inbound.length === 0) {
    return NextResponse.json({ ok: true, processed: 0 });
  }
  after(async () => {
    const storage = makeStorage();
    const sender = cfg
      ? createWhatsAppSender({ accessToken: cfg.accessToken, phoneNumberId: cfg.phoneNumberId })
      : createMockWhatsAppSender();
    for (const msg of inbound) {
      const seen = await storage.findMessageByProviderId("whatsapp", msg.providerMessageId);
      if (seen) continue;
      const trace = await handleTurn(
        {
          storage,
          judge: makeJudge(),
          writer: makeWriter(),
          secondOpinion: makeSecondOpinion(),
          crm: makeCrm(),
          calendar: makeCalendar(),
        },
        {
          externalKey: msg.externalKey,
          channel: "whatsapp",
          text: msg.text,
          providerMessageId: msg.providerMessageId,
        },
      );
      if (trace.reply) {
        const to = msg.externalKey.replace(/^whatsapp:/, "");
        await sender.send({ to, text: trace.reply });
      }
    }
    await flushTraces();
  });
  return NextResponse.json({ ok: true, processed: inbound.length });
}
