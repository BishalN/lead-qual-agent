#!/usr/bin/env node
// control-app: agent-friendly CLI to drive and check lead-qual-agent.
// Subcommands gradually disclose functionality. All output is JSON on stdout.
// Usage: node scripts/control-app.mjs <doctor|drive> [flags]  (run with --help for detail)
const BASE_DEFAULT = process.env.CONTROL_APP_BASE || "https://lead-qual-agent.vercel.app";

function out(obj) { process.stdout.write(JSON.stringify(obj, null, 2) + "\n"); }
function fail(msg, hint) { out({ ok: false, error: msg, hint }); process.exit(1); }

const args = process.argv.slice(2);
const cmd = args[0];
function flag(name, dflt) {
  const i = args.indexOf("--" + name);
  return i >= 0 ? args[i + 1] : dflt;
}

if (!cmd || cmd === "--help" || cmd === "help") {
  out({
    ok: true,
    commands: {
      doctor: "Read-only check: is this instance worth driving? GETs /demo and /inbox, expects HTTP 200. Flags: --base URL",
      drive: "Send one chat message through the real user path (POST /api/demo/message) and report decision, phase, replySource, reply, and failing guard checks. Flags: --base URL --key EXTERNAL_KEY --text 'MESSAGE'",
    },
    notes: [
      "drive is NOT idempotent: it appends a turn to the thread identified by --key. Use a fresh key (e.g. verify-<timestamp>) for a new conversation.",
      "Exit code 0 with ok:true means the instance responded; inspect the JSON fields for behavior proof.",
    ],
  });
  process.exit(0);
}

const base = flag("base", BASE_DEFAULT).replace(/\/$/, "");

if (cmd === "doctor") {
  const checks = [];
  for (const path of ["/demo", "/inbox"]) {
    try {
      const res = await fetch(base + path, { redirect: "follow" });
      checks.push({ path, status: res.status, ok: res.status === 200 });
    } catch (e) {
      checks.push({ path, ok: false, error: String(e) });
    }
  }
  const ok = checks.every((c) => c.ok);
  out({ ok, base, checks, hint: ok ? undefined : "Instance not healthy. Check deploy status on Vercel before driving it." });
  process.exit(ok ? 0 : 1);
}

if (cmd === "drive") {
  const key = flag("key");
  const text = flag("text");
  if (!key || !text) fail("drive requires --key and --text", "Example: node scripts/control-app.mjs drive --key verify-123 --text 'Hi, we want to automate invoice processing'");
  let res;
  try {
    res = await fetch(base + "/api/demo/message", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ externalKey: key, text, timezone: "Asia/Kathmandu" }),
    });
  } catch (e) {
    fail("request failed: " + e, "Run doctor first: node scripts/control-app.mjs doctor --base " + base);
  }
  const d = await res.json().catch(() => ({}));
  if (!res.ok) fail("HTTP " + res.status, "Body: " + JSON.stringify(d).slice(0, 300));
  const fails = (d.guardChecks || []).filter((c) => !c.pass).map((c) => ({ questionId: c.questionId, value: c.value }));
  out({
    ok: true,
    decision: d.decision && d.decision.kind,
    reason: d.decision && d.decision.reason,
    phase: d.phase,
    replySource: d.replySource || null,
    guardFails: fails,
    reply: d.reply || null,
  });
  process.exit(0);
}

fail("unknown command: " + cmd, "Run node scripts/control-app.mjs --help");
