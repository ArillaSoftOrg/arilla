/** Taban olcum (karar 0283, asama 0): bugunku kapinin cok turlu senaryolardaki sonucu. */
import { describe, expect, it } from "vitest";
import { MULTI_TURN_SCENARIOS } from "./multi-turn-set.ts";
import { baselineDecide, replay, summarize } from "./replay.ts";

describe("multi-turn replay baseline (decision 0283)", () => {
  it("replays every scenario and reports the baseline", () => {
    const results = replay(MULTI_TURN_SCENARIOS, baselineDecide);
    const bad = results.filter((r) => r.kind !== "ok");
    console.info(
      `[replay-baseline] ${JSON.stringify(summarize(results))}\n` +
        bad
          .map(
            (r) => `  ${r.scenario}#${r.index} ${r.kind} expected=${r.expected} actual=${r.actual}`,
          )
          .join("\n"),
    );
    expect(results.length).toBe(MULTI_TURN_SCENARIOS.flatMap((s) => s.turns).length);
  });
});
