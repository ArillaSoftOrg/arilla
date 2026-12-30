import { describe, expect, it } from "vitest";
import { dativeSuffix } from "./copy.ts";

describe("dativeSuffix", () => {
  it("follows the spoken number", () => {
    const read = [70, 85, 42, 36, 29, 40, 50].map((n) => `${n}${dativeSuffix(n)}`);
    expect(read).toEqual(["70'e", "85'e", "42'ye", "36'ya", "29'a", "40'a", "50'ye"]);
  });
});
