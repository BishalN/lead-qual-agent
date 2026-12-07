import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  createWhatsAppSender,
  parseWhatsAppInbound,
  verifyWhatsAppSignature,
} from "../src/server/channels/whatsapp";

const SECRET = "test-app-secret";

function sign(body: string): string {
  return `sha256=${createHmac("sha256", SECRET).update(body, "utf8").digest("hex")}`;
}

describe("verifyWhatsAppSignature", () => {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });

  it("accepts a valid X-Hub-Signature-256", () => {
    expect(verifyWhatsAppSignature({ rawBody: body, signatureHeader: sign(body), appSecret: SECRET })).toBe(true);
  });

  it("rejects a wrong secret", () => {
    const bad = `sha256=${createHmac("sha256", "other").update(body, "utf8").digest("hex")}`;
    expect(verifyWhatsAppSignature({ rawBody: body, signatureHeader: bad, appSecret: SECRET })).toBe(false);
  });

  it("rejects a tampered body", () => {
    expect(verifyWhatsAppSignature({ rawBody: body + " ", signatureHeader: sign(body), appSecret: SECRET })).toBe(false);
  });

  it("rejects a missing or malformed header", () => {
    expect(verifyWhatsAppSignature({ rawBody: body, signatureHeader: null, appSecret: SECRET })).toBe(false);
    expect(verifyWhatsAppSignature({ rawBody: body, signatureHeader: "md5=abc", appSecret: SECRET })).toBe(false);
  });
});

const SAMPLE_PAYLOAD = {
  object: "whatsapp_business_account",
  entry: [
    {
      id: "123",
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "1555000111", phone_number_id: "999" },
            contacts: [{ profile: { name: "Lead" }, wa_id: "9779812949150" }],
            messages: [
              {
                from: "9779812949150",
                id: "wamid.HBgNABC",
                timestamp: "1796625065",
                type: "text",
                text: { body: "Hi, I need help with lead follow-up" },
              },
              { from: "9779812949150", id: "wamid.IMG1", type: "image", image: { id: "x" } },
            ],
          },
        },
      ],
    },
  ],
};

describe("parseWhatsAppInbound", () => {
  it("normalizes text messages and keys identity by channel-scoped number", () => {
    const msgs = parseWhatsAppInbound(SAMPLE_PAYLOAD);
    expect(msgs).toEqual([
      {
        externalKey: "whatsapp:+9779812949150",
        text: "Hi, I need help with lead follow-up",
        providerMessageId: "wamid.HBgNABC",
      },
    ]);
  });

  it("ignores status callbacks and non-message payloads", () => {
    expect(parseWhatsAppInbound({ entry: [{ changes: [{ value: { statuses: [{ id: "x" }] } }] }] })).toEqual([]);
    expect(parseWhatsAppInbound({})).toEqual([]);
    expect(parseWhatsAppInbound(null)).toEqual([]);
  });
});

describe("createWhatsAppSender", () => {
  it("posts a text message to the Graph API with the bearer token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messages: [{ id: "wamid.out" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const sender = createWhatsAppSender({ accessToken: "tok", phoneNumberId: "999" });
    await sender.send({ to: "+9779812949150", text: "hello" });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v21.0/999/messages");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ messaging_product: "whatsapp", to: "9779812949150", type: "text", text: { body: "hello" } });
    vi.unstubAllGlobals();
  });

  it("throws on a Graph API error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("bad token", { status: 401 })));
    const sender = createWhatsAppSender({ accessToken: "tok", phoneNumberId: "999" });
    await expect(sender.send({ to: "+1", text: "hi" })).rejects.toThrow("WhatsApp send failed 401");
    vi.unstubAllGlobals();
  });
});
