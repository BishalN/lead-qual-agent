"use client";

import { Suspense, useEffect, useState } from "react";
import { InfoIcon } from "lucide-react";
import { parseAsString, useQueryState } from "nuqs";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Loader } from "@/components/ai-elements/loader";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from "@/components/ai-elements/reasoning";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

interface JudgmentView {
  questionId: string;
  modelId: string;
  topProbability: number;
  margin: number;
  answer:
    | { kind: "noul"; yes: number }
    | { kind: "choice"; probabilities: Record<string, number> }
    | { kind: "score"; probabilities: Record<string, number> };
  latencyMs: number;
}

interface Trace {
  phase: string;
  decision: { kind: string; reasons: string[]; field?: string };
  reply: string | null;
  replySource?: "draft" | "fallback_safe_line" | null;
  guardChecks?: { questionId: string; modelId: string; value: number; pass: boolean }[] | null;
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
  /** The real trace of the turn that produced this reply. Never invented. */
  trace?: Trace;
}

const SUGGESTIONS = [
  "Hi, we want to automate invoice processing",
  "Budget is $3k a month, my email is maya@acme.co",
  "Can I talk to a human?",
];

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

/** The honest account of a finished turn, from the response payload. */
function traceMarkdown(t: Trace): string {
  const model = t.judgments[0]?.modelId ?? "unknown";
  const latency = t.judgments[0]?.latencyMs ?? 0;
  const lines = [
    `- **Decision**: \`${t.decision.kind}${t.decision.field !== undefined ? ` (${t.decision.field})` : ""}\` — ${t.decision.reasons.join(", ") || "no reasons"}`,
    `- **Judge**: \`${model}\` answered ${t.judgments.length} typed questions in ${latency} ms`,
    `- **Draft**: ${t.replySource === "draft" ? "passed the evidence guard and sent" : t.replySource === "fallback_safe_line" ? "failed the guard twice, sent the fixed safe line" : "no reply sent (see phase)"}`,
    ...(t.guardChecks != null && t.guardChecks.length > 0
      ? [
          `- **Guard**: ${t.guardChecks.map((c) => `${c.questionId.replace("guard_", "")} ${c.pass ? "ok" : `FAIL (${c.value.toFixed(2)})`}`).join(" · ")}`,
        ]
      : []),
    `- **Thresholds**: \`${t.thresholdsVersion}\`${t.secondOpinionUsed ? " · second opinion used" : ""}`,
  ];
  return lines.join("\n");
}

const LOADING_LINES = [
  "Judging the questions, extracting evidence, drafting a reply",
  "Reading your message and weighing it up",
  "Checking the evidence, then drafting a reply",
  "Thinking it through and writing a reply",
];

export default function DemoPage() {
  return (
    <Suspense>
      <DemoChat />
    </Suspense>
  );
}

function DemoChat() {
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [trace, setTrace] = useState<Trace | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingLine, setLoadingLine] = useState(LOADING_LINES[0]);
  // The lead's identity lives in the URL (?thread=<uuid>): a reload keeps the
  // conversation, a URL without the param starts a brand-new lead.
  const [threadKey, setThreadKey] = useQueryState("thread", parseAsString);

  useEffect(() => {
    if (threadKey === null) {
      void setThreadKey(crypto.randomUUID(), { history: "replace" });
    }
  }, [threadKey, setThreadKey]);

  async function sendText(text: string) {
    const trimmed = text.trim();
    if (trimmed === "" || busy) return;
    let key = threadKey;
    if (key === null) {
      key = crypto.randomUUID();
      void setThreadKey(key, { history: "replace" });
    }
    setBusy(true);
    setLoadingLine((prev) => {
      const others = LOADING_LINES.filter((l) => l !== prev);
      return others[Math.floor(Math.random() * others.length)];
    });
    setEntries((e) => [...e, { sender: "you", text: trimmed }]);
    setInput("");
    try {
      const res = await fetch("/api/demo/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          externalKey: key,
          text: trimmed,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      const t = (await res.json()) as Trace;
      setTrace(t);
      if (t.reply !== null) {
        setEntries((e) => [...e, { sender: "agent", text: t.reply as string, trace: t }]);
      } else if (t.decision.kind === "escalate") {
        setEntries((e) => [
          ...e,
          { sender: "system", text: "Escalated to the human inbox. A draft reply is waiting for approval there.", trace: t },
        ]);
      } else if (t.decision.kind === "quarantine") {
        setEntries((e) => [...e, { sender: "system", text: "Thread quarantined for review. The agent has stopped replying.", trace: t }]);
      } else if (t.phase === "escalated" || t.phase === "quarantined") {
        setEntries((e) => [...e, { sender: "system", text: `The thread is ${t.phase}; the agent is not replying.`, trace: t }]);
      } else {
        setEntries((e) => [...e, { sender: "system", text: `Decision: ${t.decision.kind}. No reply was sent.`, trace: t }]);
      }
    } catch {
      setEntries((e) => [...e, { sender: "system", text: "Request failed. Check the server logs." }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto grid w-full max-w-6xl gap-6 px-6 py-8 lg:grid-cols-[1fr_380px]">
      <Card className="flex h-[75vh] flex-col gap-0 py-0">
        <CardHeader className="border-b px-4 py-3">
          <CardTitle className="text-base">Demo chat</CardTitle>
          <p className="text-sm text-muted-foreground">
            You are the lead, writing to Northwind Automation, a fictional AI consultancy. The
            agent qualifies you. Every reply carries its real reasoning trace.
          </p>
        </CardHeader>

        <Conversation className="min-h-0 flex-1">
          <ConversationContent className="gap-4 p-4">
            {entries.length === 0 && !busy && (
              <Alert className="mx-auto max-w-[90%]">
                <InfoIcon />
                <AlertDescription>
                  Say hello as a lead, or tap a suggestion below. Then answer its questions, or try
                  asking for a human.
                </AlertDescription>
              </Alert>
            )}
            {entries.map((m, i) =>
              m.sender === "system" ? (
                <div key={i} className="mx-auto max-w-[90%]">
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-center text-xs text-amber-700 dark:text-amber-400">
                    {m.text}
                  </div>
                  {m.trace !== undefined && (
                    <Reasoning className="mt-2">
                      <ReasoningTrigger>Show turn trace</ReasoningTrigger>
                      <ReasoningContent>{traceMarkdown(m.trace)}</ReasoningContent>
                    </Reasoning>
                  )}
                </div>
              ) : (
                <Message key={i} from={m.sender === "you" ? "user" : "assistant"}>
                  <MessageContent>
                    {m.sender === "agent" ? (
                      <MessageResponse>{m.text}</MessageResponse>
                    ) : (
                      m.text
                    )}
                  </MessageContent>
                  {m.trace !== undefined && (
                    <Reasoning>
                      <ReasoningTrigger>Show turn trace</ReasoningTrigger>
                      <ReasoningContent>{traceMarkdown(m.trace)}</ReasoningContent>
                    </Reasoning>
                  )}
                </Message>
              ),
            )}
            {busy && (
              <Message from="assistant">
                <MessageContent>
                  <span className="flex items-center gap-2 text-sm">
                    <Loader size={14} />
                    <Shimmer className="text-sm">{loadingLine}</Shimmer>
                  </span>
                </MessageContent>
              </Message>
            )}
          </ConversationContent>
          <ConversationScrollButton />
        </Conversation>

        {entries.length === 0 && (
          <Suggestions className="px-3 pb-2">
            {SUGGESTIONS.map((s) => (
              <Suggestion key={s} suggestion={s} onClick={(v) => void sendText(v)} />
            ))}
          </Suggestions>
        )}

        <div className="border-t p-3">
          <PromptInput onSubmit={(msg) => void sendText(msg.text)}>
            <PromptInputBody>
              <PromptInputTextarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Write as the lead..."
                disabled={busy}
              />
            </PromptInputBody>
            <PromptInputFooter className="justify-end">
              <PromptInputSubmit status={busy ? "submitted" : undefined} disabled={busy} />
            </PromptInputFooter>
          </PromptInput>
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
