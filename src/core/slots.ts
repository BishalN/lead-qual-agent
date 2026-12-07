/**
 * Calendar slots come from CODE only. A draft can never invent a time; the
 * slots are data handed to the writer. This slice generates the next three
 * business-day morning slots; swapping in a real calendar API is a one-file
 * change behind this function.
 */

export function nextSlots(now: Date, count: number, timezone: string): string[] {
  const slots: string[] = [];
  const cursor = new Date(now);
  let hour = 10;
  while (slots.length < count) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const day = cursor.getUTCDay();
    if (day === 0 || day === 6) continue;
    const slot = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate(), hour, 0, 0));
    slots.push(formatSlot(slot, timezone));
    hour = hour === 10 ? 14 : 10;
  }
  return slots;
}

function formatSlot(d: Date, timezone: string): string {
  const fmt = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
    timeZoneName: "short",
  });
  return fmt.format(d);
}
