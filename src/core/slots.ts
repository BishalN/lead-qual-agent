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

const ORDINALS: Record<string, number> = { first: 0, second: 1, third: 2, "1st": 0, "2nd": 1, "3rd": 2 };
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * Which offered slot did the lead mean? Ordinal ("the second one", "2"),
 * weekday ("tuesday works"), else the earliest. The basis is returned so
 * the trace shows why. Deterministic code, same role as banding.
 */
export function resolvePickedSlotIndex(leadText: string, slotLabels: readonly string[]): { index: number; basis: string } {
  const t = leadText.toLowerCase();
  for (const [word, i] of Object.entries(ORDINALS)) {
    if (new RegExp(`\\b${word}\\b`).test(t) && i < slotLabels.length) return { index: i, basis: `ordinal:${word}` };
  }
  const num = /\b([123])\b/.exec(t);
  if (num && Number(num[1]) - 1 < slotLabels.length) return { index: Number(num[1]) - 1, basis: `number:${num[1]}` };
  for (const day of WEEKDAYS) {
    if (t.includes(day)) {
      const i = slotLabels.findIndex((l) => l.toLowerCase().includes(day));
      if (i >= 0) return { index: i, basis: `weekday:${day}` };
    }
  }
  return { index: 0, basis: "fallback:earliest" };
}
