import type { CrmSyncInput, CrmSyncResult, CrmTool } from "./port";

/**
 * Mock CRM: records every sync in process memory and returns a fake id.
 * Lets the demo exercise the tool port with zero external accounts.
 * Serverless note: the record log is per-invocation; the durable evidence
 * of a sync is the turn's trace metadata, not this log.
 */

export interface MockCrmRecord {
  input: CrmSyncInput;
  externalId: string;
  at: string;
}

const records: MockCrmRecord[] = [];

export function createMockCrm(): CrmTool {
  return {
    name: "mock",
    async syncLeadOutcome(input: CrmSyncInput): Promise<CrmSyncResult> {
      const externalId = `mock-crm-${records.length + 1}`;
      records.push({ input, externalId, at: new Date().toISOString() });
      return { externalId };
    },
  };
}

/** Test/introspection hook. */
export function mockCrmRecords(): readonly MockCrmRecord[] {
  return records;
}
