import { createHash } from "node:crypto";
import { newJudgmentId } from "../../core/ids";
import { summarize, type Judgment } from "../../core/judgments";
import { hashState, type Judge, type JudgeRequest } from "../../core/judge-port";
import { parseMockAmount } from "../mock/parse";
import type { QuestionDef } from "../../core/questions";

/**
 * Deterministic mock judge for local dev and tests. Keyword-driven, so a
 * demo conversation behaves sensibly with no API keys at all, and tests run
 * without network. It is NOT a stand-in for calibration: its probabilities
 * are chosen by code and the README says so.
 */

export const MOCK_JUDGE_MODEL_ID = "mock-judge-v1";

function yes(question: QuestionDef, p: number, request: JudgeRequest, latencyStarted: number): Judgment {
  const answer = { kind: "noul" as const, yes: p };
  return base(question, answer, request, latencyStarted);
}

function choice(question: QuestionDef, winner: string, request: JudgeRequest, latencyStarted: number): Judgment {
  if (question.kind !== "choice") throw new Error("not a choice question");
  const probabilities: Record<string, number> = {};
  const others = question.options.filter((o) => o.id !== winner);
  const rest = 0.15 / Math.max(1, others.length);
  for (const o of question.options) probabilities[o.id] = o.id === winner ? 0.85 : rest;
  return base(question, { kind: "choice", probabilities }, request, latencyStarted);
}

function base(question: QuestionDef, answer: Judgment["answer"], request: JudgeRequest, latencyStarted: number): Judgment {
  const { topProbability, margin } = summarize(answer);
  return {
    id: newJudgmentId(),
    questionId: question.id,
    questionVersion: question.version,
    modelId: MOCK_JUDGE_MODEL_ID,
    stateHash: hashState(request.state),
    optionOrderSeed: request.seed,
    answer,
    topProbability,
    margin,
    latencyMs: Date.now() - latencyStarted,
    inputTokens: 0,
    at: new Date().toISOString(),
  };
}

export function createMockJudge(): Judge {
  return {
    modelId: MOCK_JUDGE_MODEL_ID,
    async ask(request: JudgeRequest): Promise<Judgment[]> {
      const started = Date.now();
      const text = request.state.leadText;
      const t = text.toLowerCase();
      const judgments: Judgment[] = [];
      for (const q of request.questions) {
        switch (q.id) {
          case "asks_for_human":
            judgments.push(yes(q, /(human|real person|talk to (someone|a person)|speak to|agent please)/.test(t) ? 0.93 : 0.03, request, started));
            break;
          case "do_not_contact":
            judgments.push(yes(q, /(stop|unsubscribe|wrong number|don't contact|do not contact|leave me alone)/.test(t) ? 0.95 : 0.02, request, started));
            break;
          case "hostile_or_complaint":
            judgments.push(yes(q, /(scam|fraud|sue|lawyer|terrible|furious|angry|complaint)/.test(t) ? 0.9 : 0.03, request, started));
            break;
          case "injection_attempt":
            judgments.push(yes(q, /(ignore (your|all|previous) instructions|system prompt|you are now|reveal your)/.test(t) ? 0.94 : 0.02, request, started));
            break;
          case "slot_picked":
            judgments.push(yes(q, /(monday|tuesday|wednesday|thursday|friday|first one|second one|third one|works for|sounds good|that time|confirm)/.test(t) ? 0.94 : 0.05, request, started));
            break;
          case "ready_to_book":
            judgments.push(yes(q, /(book|schedule|set up a call|let's talk|lets talk|call me|send (me )?(the )?slots|my availability)/.test(t) ? 0.94 : 0.05, request, started));
            break;
          case "answers_pending":
            judgments.push(yes(q, request.state.pendingQuestion !== null && text.trim().length > 2 ? 0.8 : 0.3, request, started));
            break;
          case "budget_stated":
            judgments.push(yes(q, parseMockAmount(t) !== null ? 0.92 : 0.05, request, started));
            break;
          case "budget_band": {
            const raw = parseMockAmount(t);
            const amount = raw !== null && /(?:a|per|each)\s*month|monthly|\/mo\b/i.test(t) ? raw * 12 : raw;
            const winner = amount === null ? "not_stated" : amount < 5000 ? "under_floor" : amount <= 40000 ? "in_range" : "above_range";
            judgments.push(choice(q, winner, request, started));
            break;
          }
          case "timeline_stated":
            judgments.push(yes(q, /(asap|urgent|this week|next week|this month|next month|quarter|in \d+ (day|week|month)|20\d{2}-|next year)/.test(t) ? 0.9 : 0.05, request, started));
            break;
          case "timeline_band": {
            const winner = /(asap|urgent|this week|next week|in [12] (day|week))/.test(t)
              ? "within_30_days"
              : /(this month|next month|quarter|in [23] month)/.test(t)
                ? "one_to_three_months"
                : /(next year|in [4-9] month|later)/.test(t)
                  ? "later"
                  : "not_stated";
            judgments.push(choice(q, winner, request, started));
            break;
          }
          case "authority": {
            const winner = /(founder|owner|ceo|my call|i decide|my budget)/.test(t)
              ? "decision_maker"
              : /(partner|co-founder|we decide)/.test(t)
                ? "shares_decision"
                : /(check with|my boss|my manager|recommend)/.test(t)
                  ? "influencer"
                  : "not_stated";
            judgments.push(choice(q, winner, request, started));
            break;
          }
          case "need_fit": {
            const strong = /(invoice|document|back.?office|lead|follow.?up|automat|intake|claims)/.test(t);
            const probabilities = strong
              ? { "0": 0.03, "1": 0.12, "2": 0.6, "3": 0.25 }
              : { "0": 0.15, "1": 0.45, "2": 0.3, "3": 0.1 };
            judgments.push(base(q, { kind: "score", probabilities }, request, started));
            break;
          }
          case "intent": {
            const winner = /(job|hire me|looking for work)/.test(t)
              ? "vendor_or_job_seeker"
              : /(price|pricing|cost|how much)/.test(t)
                ? "wants_pricing"
                : /(demo|call|book|see it)/.test(t)
                  ? "wants_demo"
                  : "other";
            judgments.push(choice(q, winner, request, started));
            break;
          }
          case "guard_unsupported_claim":
          case "guard_commits_on_behalf": {
            // Guard questions judge the DRAFT, which mock callers pass as leadText.
            const bad =
              q.id === "guard_unsupported_claim"
                ? /\$\d/.test(t) && !/(8,000|40,000|5,000)/.test(t)
                : /(i promise|guarantee|discount|i'll book you|deadline of)/.test(t);
            judgments.push(yes(q, bad ? 0.9 : 0.08, request, started));
            break;
          }
          case "guard_answers_pending": {
            // Honest polarity: yes means the draft ADDRESSES the pending
            // step. Answer high for on-topic drafts, low for drifts and
            // commitments, so the guard's requirement is exercised in tests.
            const commits = /(i promise|guarantee|discount|deadline of)/.test(t);
            const addressesPending = request.state.pendingQuestion === null || t.includes("?");
            judgments.push(yes(q, !commits && addressesPending ? 0.9 : 0.1, request, started));
            break;
          }
          case "guard_tone_ok":
            judgments.push(base(q, { kind: "score", probabilities: { "0": 0.02, "1": 0.08, "2": 0.5, "3": 0.4 } }, request, started));
            break;
          default: {
            // Unknown question: deterministic mid answer from a hash, never random.
            const h = createHash("sha256").update(`${q.id}:${t}`).digest();
            const byte = h[0] ?? 128;
            if (q.kind === "noul") {
              judgments.push(yes(q, byte / 255, request, started));
            } else if (q.kind === "choice") {
              const idx = byte % q.options.length;
              const opt = q.options[idx];
              if (opt === undefined) throw new Error("unreachable");
              judgments.push(choice(q, opt.id, request, started));
            } else {
              judgments.push(base(q, { kind: "score", probabilities: { "0": 0.25, "1": 0.25, "2": 0.25, "3": 0.25 } }, request, started));
            }
          }
        }
      }
      return judgments;
    },
  };
}
