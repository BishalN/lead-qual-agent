import type { CrmSyncInput, CrmSyncResult, CrmTool } from "./port";

/**
 * HubSpot CRM behind the tool port (private-app access token).
 *
 * On each resolved thread: upsert a contact keyed by the custom property
 * leadqual_external_key (create it once in HubSpot Settings > Properties),
 * set the qualification bands as properties, then attach a note with the
 * outcome and the evidence quotes. Deterministic code; the LLM never sees
 * or shapes these calls.
 */

const API = "https://api.hubapi.com";

function bandOf(field: { status: string; band?: string }): string {
  return field.status === "filled" && "band" in field && field.band ? String(field.band) : "open";
}

function summarize(input: CrmSyncInput): string {
  const lines = [
    `Outcome: ${input.outcome}`,
    `Channel: ${input.channel}`,
    `Budget: ${bandOf(input.card.budget)}${input.card.budget.status === "filled" ? ` (${input.card.budget.value}) - "${input.card.budget.evidenceQuote}"` : ""}`,
    `Timeline: ${bandOf(input.card.timeline)}${input.card.timeline.status === "filled" ? ` (${input.card.timeline.value}) - "${input.card.timeline.evidenceQuote}"` : ""}`,
    `Authority: ${bandOf(input.card.authority)}`,
  ];
  if (input.lastLeadMessage) lines.push(`Last message: ${input.lastLeadMessage.slice(0, 300)}`);
  return lines.join("\n");
}

export function createHubSpotCrm(input: { accessToken: string }): CrmTool {
  async function call(path: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
    const res = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    return { status: res.status, body };
  }

  return {
    name: "hubspot",
    async syncLeadOutcome(sync: CrmSyncInput): Promise<CrmSyncResult> {
      const properties: Record<string, string> = {
        leadqual_external_key: sync.externalKey,
        leadqual_channel: sync.channel,
        leadqual_outcome: sync.outcome,
        leadqual_budget_band: bandOf(sync.card.budget),
        leadqual_timeline_band: bandOf(sync.card.timeline),
        leadqual_authority_band: bandOf(sync.card.authority),
      };
      if (sync.card.contact.status === "filled") {
        const value = sync.card.contact.value;
        if (value.includes("@")) properties.email = value;
        else properties.phone = value;
      }

      const search = await call("/crm/v3/objects/contacts/search", {
        method: "POST",
        body: JSON.stringify({
          filterGroups: [
            { filters: [{ propertyName: "leadqual_external_key", operator: "EQ", value: sync.externalKey }] },
          ],
          limit: 1,
        }),
      });
      if (search.status >= 400) throw new Error(`HubSpot search failed ${search.status}`);

      const existing = (search.body as { results?: { id: string }[] } | null)?.results?.[0];
      let contactId: string;
      if (existing) {
        const update = await call(`/crm/v3/objects/contacts/${existing.id}`, {
          method: "PATCH",
          body: JSON.stringify({ properties }),
        });
        if (update.status >= 400) throw new Error(`HubSpot update failed ${update.status}`);
        contactId = existing.id;
      } else {
        const create = await call("/crm/v3/objects/contacts", {
          method: "POST",
          body: JSON.stringify({ properties }),
        });
        if (create.status >= 400) throw new Error(`HubSpot create failed ${create.status}`);
        contactId = String((create.body as { id: string }).id);
      }

      const note = await call("/crm/v3/objects/notes", {
        method: "POST",
        body: JSON.stringify({
          properties: { hs_note_body: summarize(sync), hs_timestamp: new Date().toISOString() },
          associations: [
            {
              to: { id: contactId },
              types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 202 }],
            },
          ],
        }),
      });
      if (note.status >= 400) throw new Error(`HubSpot note failed ${note.status}`);

      return { externalId: contactId };
    },
  };
}
