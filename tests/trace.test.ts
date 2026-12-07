import { describe, expect, it } from "vitest";
import { flushTraces, startGeneration, traceTurn, tracingEnabled } from "../src/server/trace/langfuse";

// No LANGFUSE_* keys in the test env: tracing must be a passthrough.
describe("langfuse tracing, disabled", () => {
  it("reports disabled without keys", () => {
    expect(tracingEnabled()).toBe(false);
  });

  it("traceTurn passes the result through untouched", async () => {
    const trace = { decision: { kind: "close", reasons: [] }, phase: "closed" };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const out = await traceTurn({ externalKey: "k", channel: "web", text: "hi" }, async () => trace as any);
    expect(out).toBe(trace);
  });

  it("traceTurn lets fn errors propagate", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(traceTurn({ externalKey: "k", channel: "web", text: "hi" }, async () => { throw new Error("boom"); }) as Promise<any>).rejects.toThrow("boom");
  });

  it("generation handles are safe no-ops", () => {
    const gen = startGeneration("judge-questions", "model-x", { q: 1 });
    gen.end({ a: 1 }, { input: 3 });
    gen.fail(new Error("x"));
  });

  it("flushTraces never throws", async () => {
    await expect(flushTraces()).resolves.toBeUndefined();
  });
});
