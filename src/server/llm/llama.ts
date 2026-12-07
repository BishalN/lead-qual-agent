import { z } from "zod";
import { startGeneration } from "../trace/langfuse";

/**
 * Minimal client for Meta's Llama API (chat completions). Plain fetch, no
 * SDK: the call is one POST. Responses are zod-validated at the boundary and
 * both the native shape (completion_message) and the OpenAI-compatible shape
 * (choices) are accepted.
 */

const CompletionMessage = z.object({
  role: z.string().optional(),
  content: z.union([
    z.string(),
    z.object({ type: z.string(), text: z.string() }),
  ]),
});

const ResponseSchema = z.object({
  completion_message: CompletionMessage.optional(),
  choices: z
    .array(z.object({ message: z.object({ content: z.string().nullable().optional() }).optional() }))
    .optional(),
  usage: z.object({ prompt_tokens: z.number().optional(), total_tokens: z.number().optional() }).optional(),
  metrics: z.array(z.object({ metric: z.string(), value: z.number() })).optional(),
});

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlamaClient {
  chat(input: {
    messages: ChatMessage[];
    maxTokens?: number;
    temperature?: number;
    /** Span name in the trace, e.g. "judge-questions", "extract", "draft". */
    traceName?: string;
  }): Promise<{ text: string; inputTokens: number }>;
}

export function createLlamaClient(input: { apiKey: string; baseUrl: string; model: string }): LlamaClient {
  return {
    async chat({ messages, maxTokens = 4096, temperature = 0, traceName }) {
      const gen = startGeneration(traceName ?? "llm-chat", input.model, messages);
      try {
        return await chatOnce(gen, { messages, maxTokens, temperature });
      } catch (error) {
        gen.fail(error);
        throw error;
      }
    },
  };

  async function chatOnce(
    gen: ReturnType<typeof startGeneration>,
    { messages, maxTokens, temperature }: { messages: ChatMessage[]; maxTokens: number; temperature: number },
  ): Promise<{ text: string; inputTokens: number }> {
      const res = await fetch(`${input.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${input.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: input.model,
          messages,
          max_completion_tokens: maxTokens,
          temperature,
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Llama API ${res.status}: ${body.slice(0, 300)}`);
      }
      const parsed = ResponseSchema.parse(await res.json());
      let text: string | null = null;
      const cm = parsed.completion_message;
      if (cm !== undefined) {
        text = typeof cm.content === "string" ? cm.content : cm.content.text;
      } else {
        text = parsed.choices?.[0]?.message?.content ?? null;
      }
      if (text === null) throw new Error("Llama API returned no message content");
      const inputTokens =
        parsed.usage?.prompt_tokens ??
        parsed.metrics?.find((m) => m.metric === "num_prompt_tokens")?.value ??
        0;
      gen.end(text, { input: inputTokens, total: parsed.usage?.total_tokens });
      return { text, inputTokens };
  }
}

/** Extract the first JSON object from a model response, tolerating prose around it. */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("no JSON object found in model output");
  }
  return JSON.parse(text.slice(start, end + 1));
}
