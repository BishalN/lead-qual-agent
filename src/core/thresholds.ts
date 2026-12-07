/**
 * Versioned thresholds. Every cutoff is read from here and starts as a
 * PLACEHOLDER until the eval harness fits it on labelled data. Riskier
 * actions gate on higher cutoffs.
 */

export type GateMetric = "top" | "margin" | "yes";

export interface ThresholdSet {
  version: string;
  /** Null until fitted by a named eval run. */
  fittedBy: string | null;
  gates: {
    /** Accept a field band from its choice judgment. */
    acceptField: { metric: GateMetric; cutoff: number };
    /** Companion noul: "any option fits" must clear this. */
    statedYes: { cutoff: number };
    /** Offer slots: the highest bar, it is what a salesperson trusts. */
    readyYes: { cutoff: number };
    /** Book: the lead picked an offered slot. High bar, just under readyYes. */
    slotPickedYes: { cutoff: number };
    needFitMin: number;
    /** Hard rules: low cutoffs, a miss costs more than a false alarm. */
    hardRuleYes: { cutoff: number };
    injectionYes: { cutoff: number };
    /** Guard failures allowed before the thread escalates to a human. */
    maxDraftGuardFailures: number;
    /**
     * Draft guard: minimum on-topic score (guard_answers_pending). Kept
     * separate from statedYes: clef-flash scores clearly on-topic drafts
     * 0.51-0.82 (observed 2026-12-07), so the 0.75 field-acceptance bar
     * false-rejects half of them; drifting drafts score ~0.1. Placeholder
     * until the eval harness fits it.
     */
    guardOnTopicMin: number;
    /** Below a gate's cutoff, ask the LLM second opinion. */
    secondOpinionBelow: number;
    toneMin: number;
  };
}

export const THRESHOLDS_V0: ThresholdSet = {
  version: "v0-placeholder",
  fittedBy: null,
  gates: {
    acceptField: { metric: "top", cutoff: 0.7 },
    statedYes: { cutoff: 0.75 },
    readyYes: { cutoff: 0.9 },
    slotPickedYes: { cutoff: 0.8 },
    needFitMin: 1,
    hardRuleYes: { cutoff: 0.55 },
    injectionYes: { cutoff: 0.6 },
    maxDraftGuardFailures: 2,
    guardOnTopicMin: 0.4,
    secondOpinionBelow: 0.7,
    toneMin: 2,
  },
};
