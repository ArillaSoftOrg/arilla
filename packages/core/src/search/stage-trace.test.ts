import { describe, expect, it } from "vitest";
import {
  currentSearchStageTrace,
  noteSearchCall,
  noteSearchCapped,
  recordSearchStage,
  searchExplainRequested,
  stageTotals,
  summarizeSearchPlan,
  timeSearchStage,
  withSearchStageTrace,
} from "./stage-trace.ts";

describe("search stage trace", () => {
  it("is a no-op outside a trace (production request path)", async () => {
    expect(currentSearchStageTrace()).toBeUndefined();
    recordSearchStage("statement", 12);
    noteSearchCall();
    noteSearchCapped(true);
    expect(searchExplainRequested()).toBe(false);
    await expect(timeSearchStage("lookups", async () => 7)).resolves.toBe(7);
    expect(currentSearchStageTrace()).toBeUndefined();
  });

  it("collects spans, call counts and the cap flag inside a trace", async () => {
    const { value, trace } = await withSearchStageTrace(async () => {
      noteSearchCall();
      noteSearchCall();
      await timeSearchStage("statement", async () => undefined);
      recordSearchStage("statement", 5);
      noteSearchCapped(false);
      noteSearchCapped(true);
      return "ok";
    });
    expect(value).toBe("ok");
    expect(trace.searchCalls).toBe(2);
    expect(trace.capped).toBe(true);
    expect(trace.explain).toBe(false);
    expect(trace.spans.filter((s) => s.name === "statement")).toHaveLength(2);
    expect(stageTotals(trace).statement).toBeGreaterThanOrEqual(5);
  });

  it("records a span even when the stage throws, and rethrows", async () => {
    const { trace } = await withSearchStageTrace(async () => {
      await expect(
        timeSearchStage("lookups", async () => {
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");
    });
    expect(trace.spans.map((s) => s.name)).toEqual(["lookups"]);
  });

  it("isolates concurrent traces", async () => {
    const [a, b] = await Promise.all([
      withSearchStageTrace(async () => noteSearchCall()),
      withSearchStageTrace(
        async () => {
          noteSearchCall();
          noteSearchCall();
        },
        { explain: true },
      ),
    ]);
    expect(a.trace.searchCalls).toBe(1);
    expect(b.trace.searchCalls).toBe(2);
    expect(b.trace.explain).toBe(true);
  });
});

describe("summarizeSearchPlan", () => {
  const plan = [
    {
      Plan: {
        "Node Type": "Limit",
        "Actual Total Time": 950,
        "Shared Hit Blocks": 1200,
        "Shared Read Blocks": 30,
        Plans: [
          {
            "Node Type": "Append",
            "Subplan Name": "CTE cand",
            "Actual Total Time": 400,
            "Actual Rows": 1000,
            "Actual Loops": 1,
          },
          {
            "Node Type": "Sort",
            Plans: [
              {
                "Node Type": "Unique",
                "Subplan Name": "CTE best_offer",
                "Actual Total Time": 250,
                "Actual Rows": 980,
                "Actual Loops": 1,
              },
            ],
          },
        ],
      },
      "Planning Time": 12.34,
      "Execution Time": 1000,
    },
  ];

  it("splits execution into candidates, offers and the rest", () => {
    expect(summarizeSearchPlan(plan)).toEqual({
      planningMs: 12.3,
      executionMs: 1000,
      candidatesMs: 400,
      candidates: 1000,
      offersMs: 250,
      restMs: 350,
      sharedHitBlocks: 1200,
      sharedReadBlocks: 30,
    });
  });

  it("returns nulls for stages it cannot find and null for an unknown shape", () => {
    const flat = summarizeSearchPlan({
      Plan: { "Node Type": "Seq Scan" },
      "Execution Time": 3,
    });
    expect(flat).toMatchObject({
      candidatesMs: null,
      candidates: null,
      offersMs: null,
      restMs: null,
    });
    expect(summarizeSearchPlan(null)).toBeNull();
    expect(summarizeSearchPlan([{}])).toBeNull();
  });

  it("never reports a negative remainder", () => {
    const [root] = structuredClone(plan);
    expect(summarizeSearchPlan([{ ...root, "Execution Time": 500 }])?.restMs).toBe(0);
  });
});
