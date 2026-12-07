"use client";

import { useEffect, useRef, useState } from "react";
import { SendHorizonal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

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

function decisionTone(kind: string): "default" | "secondary" | "destructive" | "outline" {
  if (kind === "escalate" || kind === "quarantine") return "destructive";
  if (kind === "offer_slots") return "default";
  return "secondary";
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
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let k = window.localStorage.getItem("leadqual-thread-key");
    if (k === null) {
      k = crypto.randomUUID();
      window.localStorage.setItem("leadqual-thread-key", k);
    }
    keyRef.current = k;
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [entries]);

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
    <main className="mx-auto grid w-full max-w-6xl gap-6 px-6 py-8 lg:grid-cols-[1fr_380px]">
      <Card className="flex min-h-[70vh] flex-col gap-0 py-0">
        <CardHeader className="border-b px-4 py-3">
          <CardTitle className="text-base">Demo chat</CardTitle>
          <CardDescription>You are the lead. The agent qualifies you.</CardDescription>
        </CardHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="space-y-3 p-4">
            {entries.map((m, i) => (
              <div
                key={i}
                className={cn(
                  "max-w-[80%] rounded-2xl px-4 py-2 text-sm",
                  m.sender === "you" && "ml-auto bg-primary text-primary-foreground",
                  m.sender === "agent" && "mr-auto bg-muted",
                  m.sender === "system" &&
                    "mx-auto max-w-[90%] rounded-lg border border-amber-500/30 bg-amber-500/10 text-center text-xs text-amber-700 dark:text-amber-400",
                )}
              >
                {m.text}
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
        </ScrollArea>
        <div className="flex gap-2 border-t p-3">
          <Input
            placeholder="Write as the lead..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void send();
            }}
          />
          <Button onClick={() => void send()} disabled={busy}>
            <SendHorizonal className="size-4" />
            Send
          </Button>
        </div>
      </Card>

      <aside className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Decision
            </CardTitle>
          </CardHeader>
          <CardContent>
            {trace === null ? (
              <p className="text-sm text-muted-foreground">Send a message to see the trace.</p>
            ) : (
              <div className="space-y-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">Action</span>
                  <Badge variant={decisionTone(trace.decision.kind)} className="font-mono">
                    {trace.decision.kind}
                    {trace.decision.field !== undefined ? ` (${trace.decision.field})` : ""}
                  </Badge>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">Phase</span>
                  <Badge variant="outline" className="font-mono">{trace.phase}</Badge>
                </div>
                <p className="font-mono text-xs text-muted-foreground">
                  {trace.decision.reasons.join(", ") || "-"}
                </p>
                <p className="font-mono text-xs text-muted-foreground">
                  thresholds: {trace.thresholdsVersion}
                </p>
                {trace.secondOpinionUsed && (
                  <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400">
                    second opinion used
                  </Badge>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Scorecard
            </CardTitle>
          </CardHeader>
          <CardContent>
            {trace === null ? (
              <p className="text-sm text-muted-foreground">-</p>
            ) : (
              <dl className="space-y-1.5 text-sm">
                {(["budget", "timeline", "authority"] as const).map((f) => (
                  <div key={f} className="flex items-center justify-between">
                    <dt className="text-muted-foreground">{f}</dt>
                    <dd className="font-mono text-xs">
                      {trace.card[f].status === "filled"
                        ? `${trace.card[f].value} (${trace.card[f].band})`
                        : "open"}
                    </dd>
                  </div>
                ))}
                <Separator />
                <div className="flex items-center justify-between">
                  <dt className="text-muted-foreground">need_fit</dt>
                  <dd className="font-mono text-xs">
                    {trace.card.needFit.status === "assessed" ? `level ${trace.card.needFit.level}` : "open"}
                  </dd>
                </div>
              </dl>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Judgments
            </CardTitle>
          </CardHeader>
          <CardContent>
            {trace === null ? (
              <p className="text-sm text-muted-foreground">-</p>
            ) : (
              <ul className="space-y-1">
                {trace.judgments.map((j, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-mono text-muted-foreground">{j.questionId}</span>
                    <span className="font-mono">{answerSummary(j)}</span>
                  </li>
                ))}
                <li className="pt-1 text-right text-[10px] text-muted-foreground/60">
                  model: {trace.judgments[0]?.modelId ?? "-"}
                </li>
              </ul>
            )}
          </CardContent>
        </Card>
      </aside>
    </main>
  );
}
