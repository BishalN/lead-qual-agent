import { randomUUID } from "node:crypto";

export type LeadId = string & { readonly __brand: "LeadId" };
export type ThreadId = string & { readonly __brand: "ThreadId" };
export type MessageId = string & { readonly __brand: "MessageId" };
export type JudgmentId = string & { readonly __brand: "JudgmentId" };
export type DecisionId = string & { readonly __brand: "DecisionId" };
export type DraftId = string & { readonly __brand: "DraftId" };

function branded<T extends string>(prefix: string): T {
  return `${prefix}_${randomUUID()}` as T;
}

export const newLeadId = (): LeadId => branded<LeadId>("lead");
export const newThreadId = (): ThreadId => branded<ThreadId>("thr");
export const newMessageId = (): MessageId => branded<MessageId>("msg");
export const newJudgmentId = (): JudgmentId => branded<JudgmentId>("jdg");
export const newDecisionId = (): DecisionId => branded<DecisionId>("dec");
export const newDraftId = (): DraftId => branded<DraftId>("drf");

export function asMessageId(raw: string): MessageId {
  if (raw.length === 0) throw new Error("empty MessageId");
  return raw as MessageId;
}

export function asThreadId(raw: string): ThreadId {
  if (raw.length === 0) throw new Error("empty ThreadId");
  return raw as ThreadId;
}

export function asDraftId(raw: string): DraftId {
  if (raw.length === 0) throw new Error("empty DraftId");
  return raw as DraftId;
}
