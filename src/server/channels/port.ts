/**
 * Channel port. A channel is a way lead messages arrive and agent replies
 * leave. The orchestrator never sees channel specifics: adapters normalize
 * inbound webhooks into { externalKey, text, providerMessageId } and expose
 * a send function for the reply. Web is the demo route; WhatsApp is the
 * first real adapter behind this port.
 */

export interface InboundMessage {
  /** Channel-scoped lead identity, e.g. "whatsapp:+97798...". */
  externalKey: string;
  text: string;
  /** Provider-assigned message id, used for dedupe (wamid on WhatsApp). */
  providerMessageId: string;
}

export interface ChannelSender {
  send(input: { to: string; text: string }): Promise<void>;
}
