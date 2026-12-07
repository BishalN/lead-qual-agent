import type { CalendarSlot, CalendarTool } from "./port";

/**
 * Google Calendar behind the tool port. OAuth2 offline access: a refresh
 * token mints short-lived access tokens; availability comes from
 * freebusy.query against the business calendar (30-minute slots inside
 * 10:00-17:00 local, weekdays); booking is events.insert. Errors are
 * thrown, never swallowed - the orchestrator records them on the trace.
 */

interface GoogleCreds {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  calendarId: string;
}

const SLOT_MINUTES = 30;
const WORK_START_HOUR = 10;
const WORK_END_HOUR = 17;

async function accessToken(c: GoogleCreds): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      refresh_token: c.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) throw new Error(`Google token refresh failed ${res.status}`);
  const body = (await res.json()) as { access_token: string };
  return body.access_token;
}

export function createGoogleCalendar(creds: GoogleCreds): CalendarTool {
  async function call(path: string, init: RequestInit): Promise<unknown> {
    const token = await accessToken(creds);
    const res = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Google Calendar ${path} failed ${res.status}: ${text.slice(0, 200)}`);
    return JSON.parse(text);
  }

  return {
    name: "google",
    async getAvailability({ now, count, timezone }) {
      const timeMin = now.toISOString();
      const horizon = new Date(now.getTime() + 14 * 24 * 3600 * 1000);
      const fb = (await call("/freeBusy", {
        method: "POST",
        body: JSON.stringify({
          timeMin,
          timeMax: horizon.toISOString(),
          items: [{ id: creds.calendarId }],
        }),
      })) as { calendars: Record<string, { busy: { start: string; end: string }[] }> };
      const busy = (fb.calendars[creds.calendarId]?.busy ?? []).map((b) => ({
        start: new Date(b.start).getTime(),
        end: new Date(b.end).getTime(),
      }));

      const slots: CalendarSlot[] = [];
      // Round up to the next 30-minute boundary so no slot starts in the past.
      const boundary = SLOT_MINUTES * 60 * 1000;
      const cursor = new Date(Math.ceil(now.getTime() / boundary) * boundary);
      while (slots.length < count && cursor < horizon) {
        const start = cursor.getTime();
        cursor.setTime(start + SLOT_MINUTES * 60 * 1000);
        const local = new Date(start);
        const localHour = Number(
          new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: timezone }).format(local),
        );
        const localDay = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: timezone }).format(local);
        if (localDay === "Sat" || localDay === "Sun") continue;
        if (localHour < WORK_START_HOUR || localHour >= WORK_END_HOUR) continue;
        const overlaps = busy.some((b) => start < b.end && start + SLOT_MINUTES * 60 * 1000 > b.start);
        if (overlaps) continue;
        slots.push({
          id: new Date(start).toISOString(),
          startAt: new Date(start).toISOString(),
          label: formatSlot(new Date(start), timezone),
        });
      }
      return slots;
    },
    async book({ slot, leadKey, summary }) {
      const event = (await call(`/calendars/${encodeURIComponent(creds.calendarId)}/events`, {
        method: "POST",
        body: JSON.stringify({
          summary,
          description: `Lead: ${leadKey}`,
          start: { dateTime: slot.startAt },
          end: { dateTime: new Date(new Date(slot.startAt).getTime() + SLOT_MINUTES * 60 * 1000).toISOString() },
        }),
      })) as { id: string };
      return { eventId: event.id };
    },
  };
}

function formatSlot(d: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
    timeZoneName: "short",
  }).format(d);
}
