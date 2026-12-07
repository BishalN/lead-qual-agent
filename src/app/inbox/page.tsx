"use client";

import { useCallback, useEffect, useState } from "react";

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
    <main className="mx-auto grid max-w-6xl gap-6 px-6 py-10 font-sans lg:grid-cols-[340px_1fr]">
      <section>
        <h1 className="text-xl font-semibold">Human inbox</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Escalations land here with reason codes and a draft. Refreshing every 4s.
        </p>
        <ul className="mt-4 space-y-2">
          {threads.length === 0 && (
            <li className="rounded-lg border border-dashed border-zinc-300 p-4 text-sm text-zinc-400">
              No threads yet. Open the <a className="underline" href="/demo">demo</a> and chat.
            </li>
          )}
          {threads.map((t) => (
            <li key={t.thread.id}>
              <button
                onClick={() => setSelected(t.thread.id)}
                className={`w-full rounded-lg border p-3 text-left text-sm transition ${
                  selected === t.thread.id ? "border-zinc-900" : "border-zinc-200 hover:border-zinc-400"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-zinc-500">{t.leadKey}</span>
                  <PhaseBadge phase={t.thread.phase} />
                </div>
                <p className="mt-1 line-clamp-2 text-zinc-700">{t.lastMessage ?? ""}</p>
                <div className="mt-1 flex items-center gap-2 text-xs text-zinc-500">
                  {t.lastDecision !== null && <span className="font-mono">{t.lastDecision.action}</span>}
                  {t.openDrafts > 0 && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">
                      {t.openDrafts} draft{t.openDrafts > 1 ? "s" : ""} pending
                    </span>
                  )}
                </div>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-zinc-200 p-4">
        {detail === null ? (
          <p className="text-sm text-zinc-400">Select a thread.</p>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <PhaseBadge phase={detail.thread.phase} />
              <div className="flex gap-2">
                <button onClick={() => void act("takeover")} className="rounded-lg border border-zinc-300 px-3 py-1 text-xs">
                  Take over
                </button>
                <button onClick={() => void act("release")} className="rounded-lg border border-zinc-300 px-3 py-1 text-xs">
                  Release to agent
                </button>
                <button onClick={() => void act("close")} className="rounded-lg border border-zinc-300 px-3 py-1 text-xs">
                  Close
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {detail.messages.map((m) => (
                <div key={m.id} className="text-sm">
                  <span className="mr-2 font-mono text-xs uppercase text-zinc-400">{m.sender}</span>
                  <span>{m.text}</span>
                </div>
              ))}
            </div>

            {detail.decisions.length > 0 && (
              <div className="rounded-lg bg-zinc-50 p-3 text-xs">
                <h3 className="font-semibold text-zinc-600">Reason codes</h3>
                <ul className="mt-1 space-y-0.5 font-mono text-zinc-600">
                  {detail.decisions.slice(-3).map((d, i) => (
                    <li key={i}>
                      {d.action}: {d.reasons.join(", ") || "-"}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {detail.drafts.filter((d) => d.status === "pending").map((d) => (
              <div key={d.id} className="rounded-lg border border-amber-300 bg-amber-50 p-3">
                <h3 className="text-xs font-semibold text-amber-800">Draft reply awaiting approval</h3>
                <p className="mt-1 text-sm">{d.text}</p>
                <button
                  onClick={() => void act("approve_draft", d.id)}
                  className="mt-2 rounded-lg bg-zinc-900 px-3 py-1 text-xs font-medium text-white"
                >
                  Approve and send
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

function PhaseBadge({ phase }: { phase: string }) {
  const tone =
    phase === "escalated" || phase === "quarantined"
      ? "bg-red-100 text-red-800"
      : phase === "ready" || phase === "booked"
        ? "bg-green-100 text-green-800"
        : "bg-zinc-100 text-zinc-700";
  return <span className={`rounded px-2 py-0.5 font-mono text-xs ${tone}`}>{phase}</span>;
}
