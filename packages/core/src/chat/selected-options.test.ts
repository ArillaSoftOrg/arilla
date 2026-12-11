import { describe, expect, it } from "vitest";
import type { ClarifyQuestion } from "./contract.ts";
import { selectedOptions } from "./service.ts";

const question = (mode?: "single" | "multi"): ClarifyQuestion => ({
  id: "q",
  title: "?",
  options: [
    { label: "A", value: "a" },
    { label: "B", value: "b" },
    { label: "Fark etmez", value: "any", any: true },
  ],
  allowCustomAnswer: true,
  skippable: true,
  ...(mode ? { mode } : {}),
});

describe("selectedOptions (decision 0283)", () => {
  it("accepts a single valid choice on any question", () => {
    expect(selectedOptions(question(), { value: "a" })?.map((o) => o.value)).toEqual(["a"]);
  });
  it("rejects unknown values and invented values", () => {
    expect(selectedOptions(question(), { value: "zzz" })).toBeNull();
    expect(selectedOptions(question("multi"), { value: "a", values: ["a", "zzz"] })).toBeNull();
  });
  it("accepts several values only on a multi question, without duplicates", () => {
    expect(
      selectedOptions(question("multi"), { value: "a", values: ["a", "b"] })?.map((o) => o.value),
    ).toEqual(["a", "b"]);
    expect(selectedOptions(question("single"), { value: "a", values: ["a", "b"] })).toBeNull();
    expect(selectedOptions(question(), { value: "a", values: ["a", "b"] })).toBeNull();
    expect(selectedOptions(question("multi"), { value: "a", values: ["a", "a"] })).toBeNull();
  });
  it("collapses to the 'any' option when it is selected with others", () => {
    expect(
      selectedOptions(question("multi"), { value: "a", values: ["a", "any"] })?.map((o) => o.value),
    ).toEqual(["any"]);
  });
});
