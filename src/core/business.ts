import type { BudgetBand, TimelineBand } from "./scorecard";

/**
 * The business the agent qualifies leads for. Demo default is a fictional
 * AI-automation consultancy; everything is overridable through env config.
 * This is the rubric the judge questions and the writer refer to.
 */

export interface BusinessProfile {
  name: string;
  tagline: string;
  offers: readonly string[];
  idealCustomer: string;
  budgetFloorUsd: number;
  typicalRangeUsd: { min: number; max: number };
  toneGuide: string;
  knowledgeBase: readonly string[];
}

export const DEFAULT_BUSINESS: BusinessProfile = {
  name: "Northwind Automation",
  tagline: "We design and ship AI agents that do real back-office work for small businesses.",
  offers: [
    "Lead qualification and follow-up agents",
    "Document-processing agents (invoices, claims, intake forms)",
    "Workflow automation audits: a fixed-scope report on what to automate first",
  ],
  idealCustomer:
    "A small or mid-size business (5-200 staff) with repetitive back-office work, " +
    "a budget of at least $5,000, and an owner who can decide within a quarter.",
  budgetFloorUsd: 5000,
  typicalRangeUsd: { min: 8000, max: 40000 },
  toneGuide:
    "Plain, warm, no pressure. Short sentences. One question per message. Never promise dates, " +
    "prices beyond the listed ranges, or discounts.",
  knowledgeBase: [
    "Northwind Automation builds AI agents for small and mid-size businesses.",
    "Typical engagements cost between $8,000 and $40,000; the minimum engagement is $5,000.",
    "A workflow automation audit is a fixed-scope engagement that takes two weeks.",
    "Discovery calls are 30 minutes and free.",
    "Northwind does not offer hourly consulting or staff augmentation.",
  ],
};

export function bandBudget(amountUsd: number, business: BusinessProfile): BudgetBand {
  if (amountUsd < business.budgetFloorUsd) return "under_floor";
  if (amountUsd <= business.typicalRangeUsd.max) return "in_range";
  return "above_range";
}

/**
 * Bucket an extracted timeline in code. The LLM extracts the phrase and its
 * day distance (structured extraction); only the bucketing lives here.
 */
export function bandTimelineDays(daysFromNow: number): TimelineBand {
  if (daysFromNow <= 30) return "within_30_days";
  if (daysFromNow <= 92) return "one_to_three_months";
  return "later";
}
