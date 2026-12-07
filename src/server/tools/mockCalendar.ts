import type { CalendarSlot, CalendarTool } from "./port";

/**
 * Mock calendar: the same next-business-day-morning slots the demo has
 * always used, now structured, plus an in-memory booking log. Booking
 * returns a fake event id; the durable evidence of a booking is the turn
 * trace, not this log.
 */

export interface MockBooking {
  slot: CalendarSlot;
  leadKey: string;
  summary: string;
  eventId: string;
  at: string;
}

const bookings: MockBooking[] = [];

const SLOT_HOURS = [10, 14] as const;

export function createMockCalendar(): CalendarTool {
  return {
    name: "mock",
    async getAvailability({ now, count, timezone }) {
      const slots: CalendarSlot[] = [];
      const cursor = new Date(now);
      let i = 0;
      while (slots.length < count) {
        cursor.setUTCDate(cursor.getUTCDate() + 1);
        const day = cursor.getUTCDay();
        if (day === 0 || day === 6) continue;
        const start = new Date(
          Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate(), SLOT_HOURS[i % 2], 0, 0),
        );
        i += 1;
        slots.push({
          id: start.toISOString(),
          startAt: start.toISOString(),
          label: formatSlot(start, timezone),
        });
      }
      return slots;
    },
    async book({ slot, leadKey, summary }) {
      const eventId = `mock-event-${bookings.length + 1}`;
      bookings.push({ slot, leadKey, summary, eventId, at: new Date().toISOString() });
      return { eventId };
    },
  };
}

/** Test/introspection hook. */
export function mockCalendarBookings(): readonly MockBooking[] {
  return bookings;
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
