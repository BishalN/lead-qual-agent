import { NextResponse } from "next/server";
import { createMemoryStorage } from "@/server/storage/memory";
import { asThreadId } from "@/core/ids";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const storage = createMemoryStorage();
  const thread = await storage.getThread(asThreadId(id));
  if (thread === null) return NextResponse.json({ error: "not found" }, { status: 404 });
  const [messages, card, judgments, decisions, drafts] = await Promise.all([
    storage.listMessages(thread.id),
    storage.getScorecard(thread.id),
    storage.listJudgments(thread.id),
    storage.listDecisions(thread.id),
    storage.listDrafts(thread.id),
  ]);
  return NextResponse.json({ thread, messages, card, judgments, decisions, drafts });
}
