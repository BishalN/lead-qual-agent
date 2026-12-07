import type { AuthorityBand, BudgetBand, TimelineBand } from "./scorecard";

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
 * Parse a budget amount from extracted text. Code parses numbers, never the
 * decision model (documented weak spot: arithmetic).
 * Returns USD amount or null when nothing parseable.
 */
export function parseBudgetAmount(text: string): number | null {
  const cleaned = text.replace(/,/g, "");
  const m = cleaned.match(/\$\s*(\d+(?:\.\d+)?)\s*(k|m)?/i) ??
    cleaned.match(/\b(\d+(?:\.\d+)?)\s*(k|m)?\s*(?:usd|dollars|bucks)\b/i) ??
    cleaned.match(/\b(\d+(?:\.\d+)?)\s*(k|m)\b/i);
  if (!m) return null;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return null;
  const suffix = (m[2] ?? "").toLowerCase();
  const amount = suffix === "k" ? base * 1000 : suffix === "m" ? base * 1_000_000 : base;
  // Recurring monthly amounts are annualized: the business bands budgets per engagement.
  return /(?:a|per|each)\s*month|monthly/i.test(text) ? amount * 12 : amount;
}

/**
 * Bucket an extracted timeline string in code. The model only extracted the
 * phrase; the date math lives here.
 */
export function bandTimeline(text: string, now: Date): TimelineBand {
  const t = text.toLowerCase();
  const days = daysFromNow(t, now);
  if (days !== null) {
    if (days <= 30) return "within_30_days";
    if (days <= 92) return "one_to_three_months";
    return "later";
  }
  if (/(asap|immediately|right away|urgent|this week|next week)/.test(t)) return "within_30_days";
  if (/(this month|next month|this quarter|next quarter|couple of months|few months)/.test(t))
    return "one_to_three_months";
  return "later";
}

function daysFromNow(text: string, now: Date): number | null {
  const inDays = text.match(/in\s+(\d+)\s+days?/);
  if (inDays) return Number(inDays[1]);
  const inWeeks = text.match(/in\s+(\d+)\s+weeks?/);
  if (inWeeks) return Number(inWeeks[1]) * 7;
  const inMonths = text.match(/in\s+(\d+)\s+months?/);
  if (inMonths) return Number(inMonths[1]) * 30;
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const target = new Date(`${iso[0]}T00:00:00Z`);
    return Math.round((target.getTime() - now.getTime()) / 86_400_000);
  }
  return null;
}

const DECISION_MAKER_WORDS =
  /\b(founder|owner|ceo|my call|i decide|i'm the one|i make the call|my budget)\b/i;
const SHARED_WORDS = /\b(partner|co-founder|we decide|together with|my wife|my husband|board)\b/i;
const INFLUENCER_WORDS =
  /\b(check with|ask my (boss|manager|team)|recommend|researching for|on behalf of)\b/i;

/** Code-side authority fallback from role words, per the question rubric. */
export function authorityFromWords(text: string): AuthorityBand | null {
  // Shared-decision words win over lone "I decide": "I decide together with
  // my partner" is a shared decision, not a solo one.
  if (SHARED_WORDS.test(text)) return "shares_decision";
  if (INFLUENCER_WORDS.test(text)) return "influencer";
  if (DECISION_MAKER_WORDS.test(text)) return "decision_maker";
  return null;
}
