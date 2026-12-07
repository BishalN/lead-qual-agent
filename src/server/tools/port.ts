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
