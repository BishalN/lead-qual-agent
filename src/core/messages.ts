import type { MessageId, ThreadId } from "./ids";

export type SenderKind = "lead" | "agent" | "human";

export type Channel = "web" | "whatsapp" | "missed_call";

export interface ThreadMessage {
  id: MessageId;
  threadId: ThreadId;
  sender: SenderKind;
  channel: Channel;
  /** Provider-side id for inbound dedupe. Null for agent-authored messages. */
  providerMessageId: string | null;
  text: string;
  at: string;
}

export function lastMessages(
  messages: readonly ThreadMessage[],
  count: number,
): ThreadMessage[] {
  return messages.slice(Math.max(0, messages.length - count));
}
