import { NextResponse } from "next/server";
import { createMemoryStorage } from "@/server/storage/memory";

export const dynamic = "force-dynamic";

export async function GET() {
  const storage = createMemoryStorage();
  const threads = await storage.listThreads();
  return NextResponse.json({ threads });
}
