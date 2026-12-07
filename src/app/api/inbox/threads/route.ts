import { NextResponse } from "next/server";
import { makeStorage } from "@/server/storage/make";

export const dynamic = "force-dynamic";

export async function GET() {
  const storage = makeStorage();
  const threads = await storage.listThreads();
  return NextResponse.json({ threads });
}
