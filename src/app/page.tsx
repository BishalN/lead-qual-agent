import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16 font-sans">
      <p className="text-sm uppercase tracking-widest text-zinc-500">Portfolio build</p>
      <h1 className="mt-2 text-4xl font-bold tracking-tight">Lead-qualification agent</h1>
      <p className="mt-4 text-lg text-zinc-700">
        Code calculates. A decision model judges. An LLM writes. Humans own the risk.
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Link
          href="/demo"
          className="rounded-xl border border-zinc-200 p-6 transition hover:border-zinc-400"
        >
          <h2 className="text-xl font-semibold">Live demo &rarr;</h2>
          <p className="mt-2 text-sm text-zinc-600">
            Chat as a lead. Watch the thread state machine, the scorecard, and every judgment with
            its probabilities update in real time.
          </p>
        </Link>
        <Link
          href="/inbox"
          className="rounded-xl border border-zinc-200 p-6 transition hover:border-zinc-400"
        >
          <h2 className="text-xl font-semibold">Human inbox &rarr;</h2>
          <p className="mt-2 text-sm text-zinc-600">
            Where escalations land: reason codes, the scorecard, and a draft reply waiting for
            approval.
          </p>
        </Link>
      </div>
      <section className="mt-12 space-y-3 text-sm text-zinc-700">
        <h2 className="text-base font-semibold text-zinc-900">How a turn works</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>The channel adapter normalises the message and dedupes by provider id.</li>
          <li>
            Typed questions (pick-one, rate, yes/no) fan out to the judge behind one port: Jev,
            Cloudflare&apos;s Clef, or an LLM baseline.
          </li>
          <li>An LLM extracts values with verbatim evidence quotes; code rejects fabricated quotes.</li>
          <li>A pure policy function maps scorecard + judgments + versioned thresholds to one action.</li>
          <li>A writer drafts words; a guard screens the draft before it sends.</li>
          <li>Every judgment and decision lands in an append-only ledger for replay.</li>
        </ol>
        <p className="pt-2 text-zinc-500">
          Thresholds in this build are placeholders: the evaluation harness in <code>eval/</code>{" "}
          fits them on labelled data next.
        </p>
      </section>
    </main>
  );
}
