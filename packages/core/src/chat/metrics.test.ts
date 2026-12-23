import { describe, expect, it } from "vitest";
import { stageMsFromTimings, tokenTotals } from "./metrics.ts";

describe("turn metrics helpers (decision 0244)", () => {
  it("strips the chat. prefix, rounds and drops invalid entries", () => {
    expect(
      stageMsFromTimings({
        "chat.gemini": 1320.6,
        "chat.total": 2210.2,
        "chat.persist": -3,
        "chat.Bad Key": 5,
        "chat.nan": Number.NaN,
      } as Record<string, number>),
    ).toEqual({ gemini: 1321, total: 2210, persist: 0 });
  });

  it("caps the number of stages", () => {
    const many = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [
        `chat.s_${String.fromCharCode(97 + (i % 26))}${i}`.replace(/\d/g, ""),
        i,
      ]),
    );
    expect(Object.keys(stageMsFromTimings(many)).length).toBeLessThanOrEqual(16);
  });

  it("sums input and output (+thought) tokens across calls", () => {
    expect(
      tokenTotals([
        {
          modelVersion: "m",
          httpStatus: 200,
          usage: { inputTokens: 10, outputTokens: 4, thoughtTokens: 2, totalTokens: 16 },
        },
        { modelVersion: "m", httpStatus: 500, usage: null },
        {
          modelVersion: "m",
          httpStatus: 200,
          usage: { inputTokens: 5, outputTokens: 1, thoughtTokens: 0, totalTokens: 6 },
        },
      ]),
    ).toEqual({ input: 15, output: 7 });
  });
});
