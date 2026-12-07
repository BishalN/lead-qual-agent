# Evaluation harness

Per the spec, the eval set comes **after** there is something working to
measure, and it doubles as the resume exhibit. This directory is the scaffold;
the steps below are the plan.

## Plan

1. Build 200-300 conversation snippets. Generate drafts with an LLM, then label
   them by hand. Do not let the model under test label its own set.
   Split: 40% fit, 40% test, 20% adversarial.
2. Label each snippet for every question in the catalog: the right option, and
   whether any option fits (the companion noul).
3. Run the set through the judges behind the one port: Jev 1.14, Jev 1.13,
   Clef-flash, and the LLM baseline. Pin model versions.
4. Per question: accuracy, macro-F1 for choices, and a reliability table (bin
   by probability, compare to hit rate).
5. Fit one threshold per decision point on the fit split (risk-coverage curve:
   raise the cutoff until precision on automated cases hits the target, read
   off the automation share). Freeze. Score once on the test split.
6. Permutation test (shuffle choice order with recorded seeds), injection set,
   paraphrase pairs. Report how many decisions flip.
7. Publish the reliability chart and the automation-vs-precision curve in the
   README. Only numbers actually measured.

## Schema

`cases.jsonl`: one conversation per line.

```json
{
  "id": "case-001",
  "split": "fit | test | adversarial",
  "messages": [{ "sender": "lead | agent", "text": "..." }],
  "labels": {
    "budget_band": { "option": "in_range", "any_fits": true },
    "asks_for_human": { "yes": false }
  }
}
```

`runs/<run-id>.jsonl`: one judgment per line, straight from the judgments
ledger (question id + version, model id, probabilities, latency, tokens), plus
the case id and the split. Fitting reads only `fit`; scoring reads `test` once.
