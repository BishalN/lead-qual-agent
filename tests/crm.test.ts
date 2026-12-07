import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleTurn, type OrchestratorDeps } from "@/server/orchestrator";
import { createMemoryStorage, resetMemoryStorageForTests } from "@/server/storage/memory";
import { createMockJudge } from "@/server/judge/mockJudge";
import { createMockWriter } from "@/server/writer/mockWriter";
import { createMockCrm } from "@/server/tools/mockCrm";
import { createHubSpotCrm } from "@/server/tools/hubspot";
import type { CrmTool } from "@/server/tools/port";
import { emptyScorecard } from "@/core/scorecard";

function deps(crm: CrmTool | null): OrchestratorDeps {
  return {
    storage: createMemoryStorage(),
    judge: createMockJudge(),
    writer: createMockWriter(),
    secondOpinion: null,
    crm,
    now: () => new Date("2026-12-07T10:00:00Z"),
  };
}

const key = (s: string) => ({ externalKey: s, channel: "web" as const, providerMessageId: null });

describe("CRM sync (tool port)", () => {
  beforeEach(() => resetMemoryStorageForTests());

  it("does not attempt a sync on a mid-qualification turn", async () => {
    const r = await handleTurn(deps(createMockCrm()), { ...key("c1"), text: "hi, we need help with documents" });
    expect(r.decision.kind).toBe("ask");
    expect(r.crm).toEqual({ attempted: false, ok: false, externalId: null, error: null });
  });

  it("syncs the outcome when the thread escalates", async () => {
    const crm = createMockCrm();
    const r = await handleTurn(deps(crm), { ...key("c2"), text: "can I talk to a human please?" });
    expect(r.decision.kind).toBe("escalate");
    expect(r.crm).toMatchObject({ attempted: true, ok: true, externalId: expect.stringMatching(/^mock-crm-/) });
  });

  it("a failing CRM never breaks the turn", async () => {
    const failing: CrmTool = {
      name: "failing",
      async syncLeadOutcome() {
        throw new Error("crm down");
      },
    };
    const r = await handleTurn(deps(failing), { ...key("c3"), text: "I want to speak to a person" });
    expect(r.decision.kind).toBe("escalate");
    expect(r.crm).toMatchObject({ attempted: true, ok: false, error: "crm down" });
  });

  it("no CRM configured means no attempt", async () => {
    const r = await handleTurn(deps(null), { ...key("c4"), text: "human please" });
    expect(r.decision.kind).toBe("escalate");
    expect(r.crm.attempted).toBe(false);
  });
});

describe("HubSpot CRM (mocked fetch)", () => {
  it("creates a contact with the external key and attaches a note", async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, body: JSON.parse(init.body as string) });
        if (url.includes("/search")) return new Response(JSON.stringify({ results: [] }), { status: 200 });
        if (url.includes("/notes")) return new Response(JSON.stringify({ id: "n1" }), { status: 201 });
        return new Response(JSON.stringify({ id: "ct1" }), { status: 201 });
      }),
    );
    const crm = createHubSpotCrm({ accessToken: "tok" });
    const card = emptyScorecard();
    const result = await crm.syncLeadOutcome({
      externalKey: "whatsapp:+15551234567",
      channel: "whatsapp",
      outcome: "closed",
      card,
      lastLeadMessage: "not interested",
    });
    expect(result.externalId).toBe("ct1");
    expect(calls[0].url).toContain("/contacts/search");
    expect(calls[1].url).toBe("https://api.hubapi.com/crm/v3/objects/contacts");
    expect((calls[1].body as { properties: Record<string, string> }).properties.leadqual_external_key).toBe(
      "whatsapp:+15551234567",
    );
    expect(calls[2].url).toContain("/notes");
    expect(
      (calls[2].body as { properties: { hs_note_body: string } }).properties.hs_note_body,
    ).toContain("Outcome: closed");
    vi.unstubAllGlobals();
  });

  it("updates instead of creating when the contact exists", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push(`${init.method} ${url}`);
        if (url.includes("/search")) return new Response(JSON.stringify({ results: [{ id: "ct9" }] }), { status: 200 });
        if (url.includes("/notes")) return new Response(JSON.stringify({ id: "n1" }), { status: 201 });
        return new Response(JSON.stringify({ id: "ct9" }), { status: 200 });
      }),
    );
    const crm = createHubSpotCrm({ accessToken: "tok" });
    const result = await crm.syncLeadOutcome({
      externalKey: "web:abc",
      channel: "web",
      outcome: "escalated",
      card: emptyScorecard(),
      lastLeadMessage: null,
    });
    expect(result.externalId).toBe("ct9");
    expect(calls[1]).toBe("PATCH https://api.hubapi.com/crm/v3/objects/contacts/ct9");
    vi.unstubAllGlobals();
  });

  it("throws on a HubSpot error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad token", { status: 401 })));
    const crm = createHubSpotCrm({ accessToken: "tok" });
    await expect(
      crm.syncLeadOutcome({ externalKey: "web:x", channel: "web", outcome: "closed", card: emptyScorecard(), lastLeadMessage: null }),
    ).rejects.toThrow("HubSpot search failed 401");
    vi.unstubAllGlobals();
  });
});
