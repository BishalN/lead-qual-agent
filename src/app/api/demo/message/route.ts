import { NextResponse } from "next/server";
import { z } from "zod";
import { handleTurn } from "@/server/orchestrator";
import { makeCalendar, makeCrm, makeJudge, makeSecondOpinion, makeWriter } from "@/server/factory";
import { makeStorage } from "@/server/storage/make";
import { flushTraces } from "@/server/trace/langfuse";

const BodySchema = z.object({
  externalKey: z.string().min(1).max(200),
  text: z.string().min(1).max(4000),
  timezone: z.string().max(60).optional(),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid body", detail: parsed.error.issues }, { status: 400 });
  }
  const trace = await handleTurn(
    {
      storage: makeStorage(),
      judge: makeJudge(),
      writer: makeWriter(),
      secondOpinion: makeSecondOpinion(),
      crm: makeCrm(),
      calendar: makeCalendar(),
    },
    {
      externalKey: parsed.data.externalKey,
      channel: "web",
      text: parsed.data.text,
      providerMessageId: null,
      timezone: parsed.data.timezone,
    },
  );
  await flushTraces();
  return NextResponse.json(trace);
}
