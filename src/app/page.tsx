import Link from "next/link";
import { ArrowRight, Bot, Inbox } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-16">
      <Badge variant="secondary">Portfolio build</Badge>
      <h1 className="mt-4 text-4xl font-bold tracking-tight">Lead-qualification agent</h1>
      <p className="mt-4 text-lg text-muted-foreground">
        Code calculates. A decision model judges. An LLM writes. Humans own the risk.
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Link href="/demo" className="group">
          <Card className="h-full transition-colors group-hover:border-foreground/40">
            <CardHeader>
              <Bot className="size-5 text-muted-foreground" />
              <CardTitle className="flex items-center gap-1">
                Live demo <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </CardTitle>
              <CardDescription>
                Chat as a lead. Watch the thread state machine, the scorecard, and every judgment
                with its probabilities update in real time.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
        <Link href="/inbox" className="group">
          <Card className="h-full transition-colors group-hover:border-foreground/40">
            <CardHeader>
              <Inbox className="size-5 text-muted-foreground" />
              <CardTitle className="flex items-center gap-1">
                Human inbox <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </CardTitle>
              <CardDescription>
                Where escalations land: reason codes, the scorecard, and a draft reply waiting for
                approval.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
      </div>

      <Separator className="my-10" />

      <section>
        <h2 className="text-base font-semibold">How a turn works</h2>
        <Card className="mt-4">
          <CardContent className="pt-6">
            <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
              <li>The channel adapter normalises the message and dedupes by provider id.</li>
              <li>
                Typed questions (pick-one, rate, yes/no) fan out to the judge behind one port: Clef,
                Jev, an LLM baseline, or a deterministic mock.
              </li>
              <li>
                An LLM extracts values with verbatim evidence quotes; code rejects fabricated
                quotes.
              </li>
              <li>
                A pure policy function maps scorecard + judgments + versioned thresholds to one
                action.
              </li>
              <li>A writer drafts words; a guard screens the draft before it sends.</li>
              <li>Every judgment and decision lands in an append-only ledger for replay.</li>
            </ol>
            <p className="pt-4 text-sm text-muted-foreground/70">
              Thresholds in this build are placeholders: the evaluation harness in{" "}
              <code className="font-mono">eval/</code> fits them on labelled data next.
            </p>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
