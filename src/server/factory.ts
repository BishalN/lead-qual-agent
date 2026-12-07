import { getConfig } from "./config";
import { createHubSpotCrm } from "./tools/hubspot";
import { createGoogleCalendar } from "./tools/googleCalendar";
import { createMockCalendar } from "./tools/mockCalendar";
import { createMockCrm } from "./tools/mockCrm";
import type { CalendarTool, CrmTool } from "./tools/port";
import type { Judge } from "../core/judge-port";
import { createClefJudge } from "./judge/clefJudge";
import { createJevJudge } from "./judge/jevJudge";
import { createLlmJudge } from "./judge/llmJudge";
import { createMockJudge } from "./judge/mockJudge";
import { createLlamaClient } from "./llm/llama";
import { createLlamaWriter } from "./writer/llmWriter";
import { createMockWriter } from "./writer/mockWriter";
import type { Writer } from "./writer/port";

/** Backend selection happens once, here. Nothing else knows which model sits behind the ports. */

export function makeJudge(): Judge {
  const cfg = getConfig();
  switch (cfg.JUDGE_BACKEND) {
    case "mock":
      return createMockJudge();
    case "jev":
      return createJevJudge({ apiKey: cfg.TYPESAFE_API_KEY ?? "", model: cfg.TYPESAFE_MODEL });
    case "clef":
      return createClefJudge({
        accountId: cfg.CF_ACCOUNT_ID ?? "",
        apiToken: cfg.CF_API_TOKEN ?? "",
        model: cfg.CLEF_MODEL,
      });
    case "llm":
      return createLlmJudge({
        client: createLlamaClient({
          apiKey: cfg.resolvedModelApiKey ?? "",
          baseUrl: cfg.MODEL_API_BASE,
          model: cfg.MODEL_NAME,
        }),
        modelId: cfg.MODEL_NAME,
      });
  }
}

export function makeWriter(): Writer {
  const cfg = getConfig();
  if (cfg.WRITER_BACKEND === "llm") {
    return createLlamaWriter({
      client: createLlamaClient({
        apiKey: cfg.resolvedModelApiKey ?? "",
        baseUrl: cfg.MODEL_API_BASE,
        model: cfg.MODEL_NAME,
      }),
      modelId: cfg.MODEL_NAME,
    });
  }
  return createMockWriter();
}

/**
 * The second opinion is always an LLM that never sees the decision model's
 * answer, so it cannot anchor. Requires MODEL_API_KEY; null when not set.
 */
export function makeSecondOpinion(): Judge | null {
  const cfg = getConfig();
  if (cfg.resolvedModelApiKey === undefined) return null;
  return createLlmJudge({
    client: createLlamaClient({ apiKey: cfg.resolvedModelApiKey, baseUrl: cfg.MODEL_API_BASE, model: cfg.MODEL_NAME }),
    modelId: cfg.MODEL_NAME,
  });
}

/** CRM tool selection: none by default; mock records in memory, hubspot needs a token. */
export function makeCrm(): CrmTool | null {
  const cfg = getConfig();
  switch (cfg.CRM_BACKEND) {
    case "none":
      return null;
    case "mock":
      return createMockCrm();
    case "hubspot":
      return createHubSpotCrm({ accessToken: cfg.HUBSPOT_ACCESS_TOKEN ?? "" });
  }
}

/** Calendar tool selection: none keeps static slots; mock and google sit behind the tool port. */
export function makeCalendar(): CalendarTool | null {
  const cfg = getConfig();
  switch (cfg.CALENDAR_BACKEND) {
    case "none":
      return null;
    case "mock":
      return createMockCalendar();
    case "google":
      return createGoogleCalendar({
        clientId: cfg.GOOGLE_CLIENT_ID ?? "",
        clientSecret: cfg.GOOGLE_CLIENT_SECRET ?? "",
        refreshToken: cfg.GOOGLE_REFRESH_TOKEN ?? "",
        calendarId: cfg.GOOGLE_CALENDAR_ID ?? "",
      });
  }
}
