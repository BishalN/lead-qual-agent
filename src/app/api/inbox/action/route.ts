import { NextResponse } from "next/server";
import { z } from "zod";
import { makeStorage } from "@/server/storage/make";
import { advance } from "@/core/thread";
import { newMessageId, asDraftId, asThreadId } from "@/core/ids";

const BodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("takeover"), threadId: z.string() }),
  z.object({ action: z.literal("release"), threadId: z.string() }),
  z.object({ action: z.literal("close"), threadId: z.string() }),
  z.object({ action: z.literal("approve_draft"), threadId: z.string(), draftId: z.string() }),
  z.object({ action: z.literal("reject_draft"), threadId: z.string(), draftId: z.string() }),
]);

export async function POST(req: Request) {
  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }
  const storage = makeStorage();
  const threadId = asThreadId(parsed.data.threadId);
  const thread = await storage.getThread(threadId);
  if (thread === null) return NextResponse.json({ error: "not found" }, { status: 404 });

  switch (parsed.data.action) {
    case "takeover":
      await storage.setHumanAssignee(threadId, "demo-operator");
      return NextResponse.json({ ok: true, phase: thread.phase });
    case "release": {
      const next = advance(thread.phase, { kind: "human_released" });
      await storage.setPhase(threadId, next);
      await storage.setHumanAssignee(threadId, null);
      await storage.resetDraftGuardFailures(threadId);
      return NextResponse.json({ ok: true, phase: next });
    }
    case "close":
      await storage.setPhase(threadId, "closed");
      return NextResponse.json({ ok: true, phase: "closed" });
    case "reject_draft": {
      const { draftId } = parsed.data;
      const drafts = await storage.listDrafts(threadId);
      const draft = drafts.find((d) => d.id === draftId);
      if (draft === undefined) return NextResponse.json({ error: "draft not found" }, { status: 404 });
      await storage.updateDraft(asDraftId(draft.id), "rejected");
      return NextResponse.json({ ok: true });
    }
    case "approve_draft": {
      const { draftId } = parsed.data;
      const drafts = await storage.listDrafts(threadId);
      const draft = drafts.find((d) => d.id === draftId);
      if (draft === undefined) return NextResponse.json({ error: "draft not found" }, { status: 404 });
      await storage.updateDraft(asDraftId(draft.id), "sent");
      await storage.appendMessage({
        id: newMessageId(),
        threadId,
        sender: "human",
        channel: thread.channel,
        providerMessageId: null,
        text: draft.text,
        at: new Date().toISOString(),
      });
      return NextResponse.json({ ok: true });
    }
  }
}
