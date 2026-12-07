import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleTurn, type OrchestratorDeps } from "@/server/orchestrator";
import { createMemoryStorage, resetMemoryStorageForTests } from "@/server/storage/memory";
import { createMockJudge } from "@/server/judge/mockJudge";
import { createMockWriter } from "@/server/writer/mockWriter";
import { createMockCalendar, mockCalendarBookings } from "@/server/tools/mockCalendar";
import { createGoogleCalendar } from "@/server/tools/googleCalendar";
import type { CalendarTool } from "@/server/tools/port";
import { resolvePickedSlotIndex } from "@/core/slots";

const NOW = new Date("2026-12-07T10:00:00Z"); // a Monday

function deps(calendar: CalendarTool | null): OrchestratorDeps {
  return {
    storage: createMemoryStorage(),
    judge: createMockJudge(),
    writer: createMockWriter(),
    secondOpinion: null,
    calendar,
    now: () => NOW,
  };
}

const key = (s: string) => ({ externalKey: s, channel: "web" as const, providerMessageId: null });

/** Drive a thread through qualification to the offer_slots turn, then book. */
async function qualifyAndBook(d: OrchestratorDeps, k: string, pickText: string) {
  await handleTurn(d, { ...key(k), text: "We want to automate invoice processing" });
  await handleTurn(d, { ...key(k), text: "Budget is $20k" });
  await handleTurn(d, { ...key(k), text: "We want it in 2 weeks" });
  const offer = await handleTurn(d, { ...key(k), text: "I'm the founder, let's book a call" });
  const book = await handleTurn(d, { ...key(k), text: pickText });
  return { offer, book };
}

describe("calendar tool (mock backend)", () => {
  beforeEach(() => resetMemoryStorageForTests());

  it("offer_slots pulls availability from the tool and the trace shows it", async () => {
    const d = deps(createMockCalendar());
    await handleTurn(d, { ...key("cal1"), text: "We want to automate invoice processing" });
    await handleTurn(d, { ...key("cal1"), text: "Budget is $20k" });
    await handleTurn(d, { ...key("cal1"), text: "We want it in 2 weeks" });
    const r = await handleTurn(d, { ...key("cal1"), text: "I'm the founder, let's book a call" });
    expect(r.decision.kind).toBe("offer_slots");
    expect(r.calendar).toMatchObject({ attempted: true, ok: true, error: null });
  });

  it("books the slot the lead picked and records the event id", async () => {
    const d = deps(createMockCalendar());
    const { book } = await qualifyAndBook(d, "cal2", "the second one works for me");
    expect(book.decision.kind).toBe("book");
    expect(book.calendar).toMatchObject({ attempted: true, ok: true, basis: "ordinal:second" });
    expect(book.calendar.eventId).toMatch(/^mock-event-/);
    expect(book.calendar.slot).toBeTruthy();
  });

  it("a failing calendar never breaks the turn", async () => {
    const failing: CalendarTool = {
      name: "failing",
      async getAvailability() {
        throw new Error("calendar down");
      },
      async book() {
        throw new Error("calendar down");
      },
    };
    const d = deps(failing);
    const { offer, book } = await qualifyAndBook(d, "cal3", "the first one works for me");
    expect(offer.decision.kind).toBe("offer_slots");
    expect(offer.reply).toBeTruthy();
    expect(offer.calendar).toMatchObject({ attempted: true, ok: false, error: "calendar down" });
    expect(book.decision.kind).toBe("book");
    expect(book.calendar).toMatchObject({ attempted: true, ok: false, error: "calendar down" });
  });

  it("no calendar configured keeps the static slots and no attempt", async () => {
    const d = deps(null);
    await handleTurn(d, { ...key("cal4"), text: "We want to automate invoice processing" });
    await handleTurn(d, { ...key("cal4"), text: "Budget is $20k" });
    await handleTurn(d, { ...key("cal4"), text: "We want it in 2 weeks" });
    const r = await handleTurn(d, { ...key("cal4"), text: "I'm the founder, let's book a call" });
    expect(r.decision.kind).toBe("offer_slots");
    expect(r.calendar.attempted).toBe(false);
  });
});

describe("resolvePickedSlotIndex", () => {
  const labels = ["Tue, Dec 8, 10:00 AM NPT", "Tue, Dec 8, 2:00 PM NPT", "Wed, Dec 9, 10:00 AM NPT"];

  it("resolves ordinals, numbers and weekdays", () => {
    expect(resolvePickedSlotIndex("the second one", labels)).toEqual({ index: 1, basis: "ordinal:second" });
    expect(resolvePickedSlotIndex("3 please", labels)).toEqual({ index: 2, basis: "number:3" });
    expect(resolvePickedSlotIndex("wednesday works", labels)).toEqual({ index: 2, basis: "weekday:wed" });
    expect(resolvePickedSlotIndex("any is fine", labels)).toEqual({ index: 0, basis: "fallback:earliest" });
  });
});

describe("Google Calendar (mocked fetch)", () => {
  const creds = { clientId: "id", clientSecret: "sec", refreshToken: "rt", calendarId: "primary" };

  function stubFetch(busy: { start: string; end: string }[]) {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, body: init.body ? (init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : JSON.parse(init.body as string)) : null });
        if (url.includes("oauth2")) return new Response(JSON.stringify({ access_token: "at" }), { status: 200 });
        if (url.includes("freeBusy"))
          return new Response(JSON.stringify({ calendars: { primary: { busy } } }), { status: 200 });
        return new Response(JSON.stringify({ id: "evt-1" }), { status: 200 });
      }),
    );
    return calls;
  }

  it("freeBusy drives availability and skips busy windows", async () => {
    // busy covers 10:00-12:00 UTC on Monday Dec 7, the first natural slots
    const calls = stubFetch([{ start: "2026-12-07T10:00:00Z", end: "2026-12-07T12:00:00Z" }]);
    const cal = createGoogleCalendar(creds);
    const slots = await cal.getAvailability({ now: NOW, count: 3, timezone: "UTC" });
    expect(calls[0].url).toContain("oauth2.googleapis.com/token");
    expect(calls[1].url).toContain("/freeBusy");
    expect(slots.length).toBe(3);
    // busy slots are skipped, so the first slot must be at/after 12:00 Dec 7
    expect(slots[0].startAt >= "2026-12-07T12:00:00").toBe(true);
    vi.unstubAllGlobals();
  });

  it("book inserts an event for the picked slot", async () => {
    const calls = stubFetch([]);
    const cal = createGoogleCalendar(creds);
    const result = await cal.book({
      slot: { id: "2026-12-08T10:00:00.000Z", startAt: "2026-12-08T10:00:00.000Z", label: "Tue 10am" },
      leadKey: "web:x",
      summary: "Discovery call",
    });
    expect(result.eventId).toBe("evt-1");
    const insert = calls.find((c) => c.url.includes("/events"));
    expect((insert?.body as { start: { dateTime: string } }).start.dateTime).toBe("2026-12-08T10:00:00.000Z");
    vi.unstubAllGlobals();
  });
});
