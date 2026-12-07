import type { AuthorityBand } from "../../core/scorecard";

/**
 * Deterministic helpers for the MOCK judge and writer (offline dev and unit
 * tests). The production extraction path is the LLM returning structured
 * fields; these regexes exist only so the mocks behave plausibly.
 */

export function parseMockAmount(text: string): number | null {
  const cleaned = text.replace(/,/g, "");
  const m = cleaned.match(/\$\s*(\d+(?:\.\d+)?)\s*(k|m)?/i) ??
    cleaned.match(/\b(\d+(?:\.\d+)?)\s*(k|m)?\s*(?:usd|dollars|bucks)\b/i) ??
    cleaned.match(/\b(\d+(?:\.\d+)?)\s*(k|m)\b/i);
  if (!m) return null;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return null;
  const suffix = (m[2] ?? "").toLowerCase();
  return suffix === "k" ? base * 1000 : suffix === "m" ? base * 1_000_000 : base;
}

export function mockTimelineDays(text: string): number | null {
  const t = text.toLowerCase();
  const inDays = t.match(/in\s+(\d+)\s+days?/);
  if (inDays) return Number(inDays[1]);
  const inWeeks = t.match(/in\s+(\d+)\s+weeks?/);
  if (inWeeks) return Number(inWeeks[1]) * 7;
  const inMonths = t.match(/in\s+(\d+)\s+months?/);
  if (inMonths) return Number(inMonths[1]) * 30;
  const iso = t.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) {
    return Math.max(0, Math.round((new Date(`${iso[0]}T00:00:00Z`).getTime() - Date.now()) / 86_400_000));
  }
  if (/(asap|immediately|right away|urgent|this week|next week)/.test(t)) return 7;
  if (/(this month|next month)/.test(t)) return 30;
  if (/(this quarter|next quarter|couple of months|few months)/.test(t)) return 90;
  if (/(next year|later|someday)/.test(t)) return 365;
  return null;
}

const DECISION_MAKER_WORDS =
  /\b(founder|owner|ceo|my call|i decide|i'm the one|i make the call|my budget)\b/i;
const SHARED_WORDS = /\b(partner|co-founder|we decide|together with|my wife|my husband|board)\b/i;
const INFLUENCER_WORDS =
  /\b(check with|ask my (boss|manager|team)|recommend|researching for|on behalf of)\b/i;

export function mockAuthority(text: string): AuthorityBand | null {
  if (SHARED_WORDS.test(text)) return "shares_decision";
  if (INFLUENCER_WORDS.test(text)) return "influencer";
  if (DECISION_MAKER_WORDS.test(text)) return "decision_maker";
  return null;
}
