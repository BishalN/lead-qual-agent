import type { Scorecard } from "../../core/scorecard";

/**
 * Tool port. Tools are deterministic code the orchestrator calls when policy
 * decides, never something the LLM invokes. The CRM is the first tool: when
 * a thread resolves (closed or escalated), the lead's outcome is synced out.
 * Implementations: mock (recorded no-op, default for the demo) and HubSpot.
 */

export interface CrmSyncInput {
  externalKey: string;
  channel: "web" | "whatsapp" | "missed_call";
  outcome: "closed" | "escalated";
  card: Scorecard;
  /** The lead's most recent message, for the activity note. */
  lastLeadMessage: string | null;
}

export interface CrmSyncResult {
  /** The CRM's id for the contact/lead it upserted. */
  externalId: string;
}

export interface CrmTool {
  readonly name: string;
  syncLeadOutcome(input: CrmSyncInput): Promise<CrmSyncResult>;
}

/**
 * Calendar tool. Availability comes from code only: the writer receives
 * slot labels as data and can never invent a time. Mock generates the next
 * business-day slots; Google Calendar reads free/busy and books real
 * events.
 */

export interface CalendarSlot {
  /** Stable id: the ISO start time. */
  id: string;
  startAt: string;
  /** Human label handed to the writer, e.g. "Tue, Dec 9, 10:00 AM NPT". */
  label: string;
}

export interface CalendarTool {
  readonly name: string;
  getAvailability(input: { now: Date; count: number; timezone: string }): Promise<CalendarSlot[]>;
  book(input: { slot: CalendarSlot; leadKey: string; summary: string }): Promise<{ eventId: string }>;
}
