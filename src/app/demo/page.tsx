"use client";

import { useEffect, useRef, useState } from "react";

interface JudgmentView {
  questionId: string;
  modelId: string;
  topProbability: number;
  margin: number;
  answer:
    | { kind: "noul"; yes: number }
    | { kind: "choice"; probabilities: Record<string, number> }
    | { kind: "score"; probabilities: Record<string, number> };
}

interface Trace {
  phase: string;
  decision: { kind: string; reasons: string[]; field?: string };
  reply: string | null;
  judgments: JudgmentView[];
  card: {
    budget: { status: string; value?: string; band?: string };
    timeline: { status: string; value?: string; band?: string };
    authority: { status: string; value?: string; band?: string };
    needFit: { status: string; level?: number };
  };
  secondOpinionUsed: boolean;
  thresholdsVersion: string;
}

interface ChatEntry {
  sender: "you" | "agent" | "system";
  text: string;
}

function answerSummary(j: JudgmentView): string {
  if (j.answer.kind === "noul") return `yes ${(j.answer.yes * 100).toFixed(0)}%`;
  const entries = Object.entries(j.answer.probabilities).sort((a, b) => b[1] - a[1]);
  const top = entries[0];
  if (!top) return "-";
  return `${top[0]} ${(top[1] * 100).toFixed(0)}%`;
}

export default function DemoPage() {
  const [entries, setEntries] = useState<ChatEntry[]>([
    {
      sender: "system",
      text: "You are a lead writing to Northwind Automation, a fictional AI consultancy. Try: \"Hi, we want to automate invoice processing\". Then answer its questions, or try asking for a human.",
    },
  ]);
  const [input, setInput] = useState("");
  const [trace, setTrace] = useState<Trace | null>(null);
  const [busy, setBusy] = useState(false);
  const keyRef = useRef<string>("");
  useEffect(() => {
    let k = window.localStorage.getItem("leadqual-thread-key");
    if (k === null) {
      k = crypto.randomUUID();
      window.localStorage.setItem("leadqual-thread-key", k);
    }
    keyRef.current = k;
  }, []);

  async function send() {
    const text = input.trim();
    if (text === "" || busy) return;
    setBusy(true);
    setEntries((e) => [...e, { sender: "you", text }]);
    setInput("");
    try {
      const res = await fetch("/api/demo/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          externalKey: keyRef.current || "anon",
          text,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      const t = (await res.json()) as Trace;
      setTrace(t);
      if (t.reply !== null) {
        setEntries((e) => [...e, { sender: "agent", text: t.reply as string }]);
      } else if (t.decision.kind === "escalate") {
        setEntries((e) => [
          ...e,
          { sender: "system", text: "Escalated to the human inbox. A draft reply is waiting for approval there." },
        ]);
      } else if (t.decision.kind === "quarantine") {
        setEntries((e) => [...e, { sender: "system", text: "Thread quarantined for review. The agent has stopped replying." }]);
      } else if (t.phase === "escalated" || t.phase === "quarantined") {
        setEntries((e) => [...e, { sender: "system", text: `The thread is ${t.phase}; the agent is not replying.` }]);
      }
    } catch {
      setEntries((e) => [...e, { sender: "system", text: "Request failed. Check the server logs." }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-6 px-6 py-10 font-sans lg:grid-cols-[1fr_380px]">
      <section className="flex min-h-[70vh] flex-col rounded-xl border border-zinc-200">
        <header className="border-b border-zinc-200 px-4 py-3">
          <h1 className="font-semibold">Demo chat</h1>
          <p className="text-xs text-zinc-500">You are the lead. The agent qualifies you.</p>
        </header>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {entries.map((m, i) => (
            <div
              key={i}
              className={
                m.sender === "you"
                  ? "ml-auto max-w-[80%] rounded-2xl bg-zinc-900 px-4 py-2 text-sm text-white"
                  : m.sender === "agent"
                    ? "mr-auto max-w-[80%] rounded-2xl bg-zinc-100 px-4 py-2 text-sm"
                    : "mx-auto max-w-[90%] rounded-lg bg-amber-50 px-3 py-2 text-center text-xs text-amber-900"
              }
            >
              {m.text}
            </div>
          ))}
        </div>
        <div className="flex gap-2 border-t border-zinc-200 p-3">
          <input
            className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-500"
            placeholder="Write as the lead..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void send();
            }}
          />
          <button
            onClick={() => void send()}
            disabled={busy}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </section>

      <aside className="space-y-4">
        <section className="rounded-xl border border-zinc-200 p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Decision</h2>
          {trace === null ? (
            <p className="mt-2 text-sm text-zinc-400">Send a message to see the trace.</p>
          ) : (
            <div className="mt-2 space-y-1 text-sm">
              <p>
                <span className="text-zinc-500">Action:</span>{" "}
                <span className="font-mono font-semibold">
                  {trace.decision.kind}
                  {trace.decision.field !== undefined ? `(${trace.decision.field})` : ""}
                </span>
              </p>
              <p>
                <span className="text-zinc-500">Phase:</span> <span className="font-mono">{trace.phase}</span>
              </p>
              <p>
                <span className="text-zinc-500">Reasons:</span>{" "}
                <span className="font-mono text-xs">{trace.decision.reasons.join(", ") || "-"}</span>
              </p>
              <p>
                <span className="text-zinc-500">Thresholds:</span>{" "}
                <span className="font-mono text-xs">{trace.thresholdsVersion}</span>
                {trace.secondOpinionUsed && <span className="ml-2 text-xs text-amber-700">second opinion used</span>}
              </p>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-zinc-200 p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Scorecard</h2>
          {trace === null ? (
            <p className="mt-2 text-sm text-zinc-400">-</p>
          ) : (
            <dl className="mt-2 space-y-1 text-sm">
              {(["budget", "timeline", "authority"] as const).map((f) => (
                <div key={f} className="flex justify-between">
                  <dt className="text-zinc-500">{f}</dt>
                  <dd className="font-mono text-xs">
                    {trace.card[f].status === "filled"
                      ? `${trace.card[f].value} (${trace.card[f].band})`
                      : "open"}
                  </dd>
                </div>
              ))}
              <div className="flex justify-between">
                <dt className="text-zinc-500">need_fit</dt>
                <dd className="font-mono text-xs">
                  {trace.card.needFit.status === "assessed" ? `level ${trace.card.needFit.level}` : "open"}
                </dd>
              </div>
            </dl>
          )}
        </section>

        <section className="rounded-xl border border-zinc-200 p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Judgments</h2>
          {trace === null ? (
            <p className="mt-2 text-sm text-zinc-400">-</p>
          ) : (
            <ul className="mt-2 space-y-1">
              {trace.judgments.map((j, i) => (
                <li key={i} className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-mono text-zinc-600">{j.questionId}</span>
                  <span className="font-mono">{answerSummary(j)}</span>
                </li>
              ))}
              <li className="pt-1 text-right text-[10px] text-zinc-400">
                model: {trace.judgments[0]?.modelId ?? "-"}
              </li>
            </ul>
          )}
        </section>
      </aside>
    </main>
  );
}
