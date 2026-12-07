import { z } from "zod";

/**
 * Server config, parsed once at the boundary. No silent fallbacks between
 * judge backends: if you ask for jev without a key, you get a clear error.
 */

const EnvSchema = z.object({
  JUDGE_BACKEND: z.enum(["mock", "llm", "jev", "clef"]).default("mock"),
  WRITER_BACKEND: z.enum(["mock", "llm"]).default("mock"),
  MODEL_API_KEY: z.string().optional(),
  /** Legacy alias for MODEL_API_KEY. */
  LLAMA_API_KEY: z.string().optional(),
  MODEL_API_BASE: z.string().url().default("https://api.meta.ai/v1"),
  MODEL_NAME: z.string().default("muse-spark-1.3"),
  TYPESAFE_API_KEY: z.string().optional(),
  TYPESAFE_MODEL: z.string().default("jev-1.14.0"),
  CF_ACCOUNT_ID: z.string().optional(),
  CF_API_TOKEN: z.string().optional(),
  CLEF_MODEL: z.string().default("clef-flash"),
  DATABASE_URL: z.string().optional(),
  /** WhatsApp Cloud API. All four required for the webhook route to serve. */
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  /** "true" lets the webhook run without Meta credentials, with a no-op sender. Demo only. */
  WHATSAPP_MOCK: z.string().optional(),
  /** CRM sync target: none (default), mock (recorded no-op), hubspot (requires token). */
  CRM_BACKEND: z.enum(["none", "mock", "hubspot"]).default("none"),
  HUBSPOT_ACCESS_TOKEN: z.string().optional(),
  /** Calendar tool: none (static slots, default), mock, google (requires the four GOOGLE_* vars). */
  CALENDAR_BACKEND: z.enum(["none", "mock", "google"]).default("none"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REFRESH_TOKEN: z.string().optional(),
  GOOGLE_CALENDAR_ID: z.string().optional(),
});

export type AppConfig = z.infer<typeof EnvSchema> & { resolvedModelApiKey: string | undefined };

let cached: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (cached === null) {
    const env = EnvSchema.parse({
      JUDGE_BACKEND: process.env.JUDGE_BACKEND,
      WRITER_BACKEND: process.env.WRITER_BACKEND,
      MODEL_API_KEY: process.env.MODEL_API_KEY,
      LLAMA_API_KEY: process.env.LLAMA_API_KEY,
      MODEL_API_BASE: process.env.MODEL_API_BASE,
      MODEL_NAME: process.env.MODEL_NAME,
      TYPESAFE_API_KEY: process.env.TYPESAFE_API_KEY,
      TYPESAFE_MODEL: process.env.TYPESAFE_MODEL,
      CF_ACCOUNT_ID: process.env.CF_ACCOUNT_ID,
      CF_API_TOKEN: process.env.CF_API_TOKEN,
      CLEF_MODEL: process.env.CLEF_MODEL,
      DATABASE_URL: process.env.DATABASE_URL,
      WHATSAPP_VERIFY_TOKEN: process.env.WHATSAPP_VERIFY_TOKEN,
      WHATSAPP_APP_SECRET: process.env.WHATSAPP_APP_SECRET,
      WHATSAPP_ACCESS_TOKEN: process.env.WHATSAPP_ACCESS_TOKEN,
      WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID,
      WHATSAPP_MOCK: process.env.WHATSAPP_MOCK,
      CRM_BACKEND: process.env.CRM_BACKEND,
      HUBSPOT_ACCESS_TOKEN: process.env.HUBSPOT_ACCESS_TOKEN,
      CALENDAR_BACKEND: process.env.CALENDAR_BACKEND,
      GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
      GOOGLE_REFRESH_TOKEN: process.env.GOOGLE_REFRESH_TOKEN,
      GOOGLE_CALENDAR_ID: process.env.GOOGLE_CALENDAR_ID,
    });
    const resolvedModelApiKey = env.MODEL_API_KEY ?? env.LLAMA_API_KEY;
    if ((env.JUDGE_BACKEND === "llm" || env.WRITER_BACKEND === "llm") && resolvedModelApiKey === undefined) {
      throw new Error("MODEL_API_KEY is required for the llm backend");
    }
    if (env.JUDGE_BACKEND === "jev" && env.TYPESAFE_API_KEY === undefined) {
      throw new Error("JUDGE_BACKEND=jev requires TYPESAFE_API_KEY");
    }
    if (env.JUDGE_BACKEND === "clef" && (env.CF_ACCOUNT_ID === undefined || env.CF_API_TOKEN === undefined)) {
      throw new Error("JUDGE_BACKEND=clef requires CF_ACCOUNT_ID and CF_API_TOKEN");
    }
    if (env.CRM_BACKEND === "hubspot" && env.HUBSPOT_ACCESS_TOKEN === undefined) {
      throw new Error("CRM_BACKEND=hubspot requires HUBSPOT_ACCESS_TOKEN");
    }
    if (
      env.CALENDAR_BACKEND === "google" &&
      (env.GOOGLE_CLIENT_ID === undefined ||
        env.GOOGLE_CLIENT_SECRET === undefined ||
        env.GOOGLE_REFRESH_TOKEN === undefined ||
        env.GOOGLE_CALENDAR_ID === undefined)
    ) {
      throw new Error("CALENDAR_BACKEND=google requires GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, GOOGLE_CALENDAR_ID");
    }
    cached = { ...env, resolvedModelApiKey };
  }
  return cached;
}

/** Test hook: reset the cached config. */
export function resetConfig(): void {
  cached = null;
}
