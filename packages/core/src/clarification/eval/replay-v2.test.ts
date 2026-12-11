/** Yeni tek karar noktasinin cok turlu senaryolardaki olcumu (karar 0283), tabanla yan yana. */
import { describe, expect, it } from "vitest";
import { MULTI_TURN_SCENARIOS } from "./multi-turn-set.ts";
import { baselineDecide, replay, summarize, v2Decide } from "./replay.ts";

describe("multi-turn replay: unified decision point (decision 0283)", () => {
  it("is not worse than the baseline and never repeats a settled facet", () => {
    const base = replay(MULTI_TURN_SCENARIOS, baselineDecide);
    const next = replay(MULTI_TURN_SCENARIOS, v2Decide);
    const bad = next.filter((r) => r.kind !== "ok");
    console.info(
      `[replay-v2] baseline=${JSON.stringify(summarize(base))} v2=${JSON.stringify(summarize(next))}\n` +
        bad
          .map(
            (r) => `  ${r.scenario}#${r.index} ${r.kind} expected=${r.expected} actual=${r.actual}`,
          )
          .join("\n"),
    );
    expect(summarize(next).ok).toBeGreaterThanOrEqual(summarize(base).ok);
    expect(summarize(next).repeat).toBe(0);
    expect(summarize(next).unnecessary).toBe(0);
  });
});
