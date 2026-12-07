"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

interface ThreadSummary {
  thread: { id: string; phase: string; humanAssignee: string | null; channel: string };
  leadKey: string;
  lastMessage: string | null;
  lastAt: string | null;
  openDrafts: number;
  lastDecision: { action: string; reasons: string[] } | null;
}

interface ThreadDetail {
  thread: { id: string; phase: string; humanAssignee: string | null };
  messages: { id: string; sender: string; text: string; at: string }[];
  card: Record<string, unknown>;
  decisions: { action: string; reasons: string[]; at: string; thresholdVersion: string }[];
  drafts: { id: string; text: string; status: string }[];
}

export default function InboxPage() {
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<ThreadDetail | null>(null);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/inbox/threads");
    const data = (await res.json()) as { threads: ThreadSummary[] };
    setThreads(data.threads);
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/inbox/thread/${id}`);
    if (res.ok) setDetail((await res.json()) as ThreadDetail);
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 4000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    if (selected !== null) void loadDetail(selected);
  }, [selected, loadDetail, threads]);

  async function act(action: string, draftId?: string) {
    if (selected === null) return;
    await fetch("/api/inbox/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, threadId: selected, draftId }),
    });
    await refresh();
    await loadDetail(selected);
  }

  return (
    <main className="mx-auto grid w-full max-w-6xl gap-6 px-6 py-8 lg:grid-cols-[340px_1fr]">
      <section>
        <h1 className="text-xl font-semibold">Human inbox</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Escalations land here with reason codes and a draft. Refreshing every 4s.
        </p>
        <div className="mt-4 space-y-2">
          {threads.length === 0 && (
            <Card className="border-dashed">
              <CardContent className="pt-6 text-sm text-muted-foreground">
                No threads yet. Open the{" "}
                <Link className="underline" href="/demo">
                  demo
                </Link>{" "}
                and chat.
              </CardContent>
            </Card>
          )}
          {threads.map((t) => (
            <button key={t.thread.id} onClick={() => setSelected(t.thread.id)} className="w-full text-left">
              <Card
                className={cn(
                  "py-3 transition-colors",
                  selected === t.thread.id ? "border-foreground" : "hover:border-foreground/40",
                )}
              >
                <CardContent className="px-4">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-muted-foreground">{t.leadKey}</span>
                    <PhaseBadge phase={t.thread.phase} />
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm">{t.lastMessage ?? ""}</p>
                  <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                    {t.lastDecision !== null && (
                      <Badge variant="outline" className="font-mono">{t.lastDecision.action}</Badge>
                    )}
                    {t.openDrafts > 0 && (
                      <Badge className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400">
                        {t.openDrafts} draft{t.openDrafts > 1 ? "s" : ""} pending
                      </Badge>
                    )}
                  </div>
                </CardContent>
              </Card>
            </button>
          ))}
        </div>
      </section>

      <Card className="min-h-[60vh]">
        {detail === null ? (
          <CardContent className="pt-6 text-sm text-muted-foreground">Select a thread.</CardContent>
        ) : (
          <>
            <CardHeader className="border-b">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CardTitle className="text-base">Thread</CardTitle>
                  <PhaseBadge phase={detail.thread.phase} />
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => void act("takeover")}>
                    Take over
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void act("release")}>
                    Release to agent
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void act("close")}>
                    Close
                  </Button>
                </div>
              </div>
              <CardDescription className="font-mono text-xs">{detail.thread.id}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <ScrollArea className="max-h-80">
                <div className="space-y-2 pr-3">
                  {detail.messages.map((m) => (
                    <div key={m.id} className="text-sm">
                      <span className="mr-2 font-mono text-xs uppercase text-muted-foreground">
                        {m.sender}
                      </span>
                      <span>{m.text}</span>
                    </div>
                  ))}
                </div>
              </ScrollArea>

              {detail.decisions.length > 0 && (
                <Card className="bg-muted/50 py-3">
                  <CardContent className="px-4">
                    <h3 className="text-xs font-semibold">Reason codes</h3>
                    <ul className="mt-1 space-y-0.5 font-mono text-xs text-muted-foreground">
                      {detail.decisions.slice(-3).map((d, i) => (
                        <li key={i}>
                          {d.action}: {d.reasons.join(", ") || "-"}
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )}

              {detail.drafts
                .filter((d) => d.status === "pending")
                .map((d) => (
                  <Card key={d.id} className="border-amber-500/40 bg-amber-500/10 py-3">
                    <CardContent className="px-4">
                      <h3 className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                        Draft reply awaiting approval
                      </h3>
                      <p className="mt-1 text-sm">{d.text}</p>
                      <div className="mt-3 flex gap-2">
                        <Button size="sm" onClick={() => void act("approve_draft", d.id)}>
                          Approve and send
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => void act("reject_draft", d.id)}>
                          Reject
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
            </CardContent>
          </>
        )}
      </Card>
    </main>
  );
}

function PhaseBadge({ phase }: { phase: string }) {
  const variant =
    phase === "escalated" || phase === "quarantined"
      ? "destructive"
      : phase === "ready" || phase === "booked"
        ? "default"
        : "secondary";
  return <Badge variant={variant} className="font-mono">{phase}</Badge>;
}
