import { describe, expect, it } from "vitest";
import { mobileQuestion } from "./feed.ts";

const base = {
  id: "q",
  title: "Hangisi?",
  options: [{ label: "Bir", value: "a", description: "gizli" }],
  allowCustomAnswer: true,
  skippable: true,
};

describe("mobileQuestion (decision 0412)", () => {
  it.each(["single", "multi", "open"] as const)("adds the additive mode field for %s", (mode) => {
    expect(mobileQuestion({ ...base, mode })).toMatchObject({
      mode,
      multi: mode === "multi",
      allowCustomAnswer: true,
      skippable: true,
    });
  });

  it("keeps the old shape when the stored question has no mode (older rows, old clients)", () => {
    const question = mobileQuestion(base);
    expect("mode" in question).toBe(false);
    expect(question.multi).toBe(false);
    expect(question.options).toEqual([{ label: "Bir", value: "a" }]);
  });

  it("drops unknown mode values instead of forwarding them", () => {
    expect("mode" in mobileQuestion({ ...base, mode: "weird" })).toBe(false);
  });

  it("passes allowCustomAnswer through so web and mobile apply the same rule", () => {
    expect(mobileQuestion({ ...base, allowCustomAnswer: false }).allowCustomAnswer).toBe(false);
  });
});
