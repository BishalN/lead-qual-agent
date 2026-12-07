# Calendar tool

The second tool behind `src/server/tools/port.ts`. Availability comes from code only; the writer receives slot labels as data and can never invent a time.

## How it works

- `offer_slots` decisions pull availability from the tool (`getAvailability`) instead of the static generator. On failure the static slots are used and the error lands on the turn trace - the turn never breaks.
- `book` decisions resolve which offered slot the lead meant (`resolvePickedSlotIndex` in `src/core/slots.ts`: ordinal, number, weekday, else earliest - the basis is recorded on the trace) and call `book`, returning the event id.
- Every turn trace carries `calendar: { attempted, ok, eventId, slot, basis, error }`.
- Backends via `CALENDAR_BACKEND`: `none` (static slots, previous behavior), `mock` (structured slots + in-memory booking log), `google`.

## Google Calendar

`src/server/tools/googleCalendar.ts`: OAuth2 refresh-token flow, `freebusy.query` for availability (30-minute slots, weekdays 10:00-17:00 local, busy windows skipped), `events.insert` for booking. Requires `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_CALENDAR_ID`; errors loudly without them.

Known gap, by design: slot-pick resolution is deterministic text matching (ordinal/number/weekday), not an LLM read. Ambiguous picks fall back to the earliest slot and the trace says `fallback:earliest`. Per-slot disambiguation via structured extraction belongs to the eval milestone.
