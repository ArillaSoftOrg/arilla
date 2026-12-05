import { describe, expect, it } from "vitest";
import type { QueryToken } from "./analyze.ts";
import { gradeItem } from "./grade.ts";
import { tokenLadder } from "./stages.ts";

const tokens = (text: string): QueryToken[] =>
  text.split(" ").map((value, pos) => ({ value, alternatives: [], kind: "word" as const, pos }));
const grade = (query: string, title: string) =>
  gradeItem(tokens(query), { title, brandName: null }).tier;
const steps = (query: string) =>
  tokenLadder(tokens(query)).map((step) => step.tokens.map((token) => token.value).join(" "));

describe("generic head noun (decision 0250)", () => {
  it("rejects products matching only the generic noun", () => {
    expect(grade("cim bicme makinesi", "Dyson Saç Kurutma Makinesi Standı")).toBe("none");
    expect(grade("camasir makinesi", "Philips Kahve Makinesi")).toBe("none");
  });

  it("keeps products matching a distinctive word", () => {
    expect(grade("cim bicme makinesi", "Benzinli Çim Biçme Makinesi")).toBe("exact");
    expect(grade("cim bicme makinesi", "Çim Biçme Yedek Bıçağı")).toBe("close");
  });

  it("leaves a lone generic query alone", () => {
    expect(grade("makinesi", "Philips Kahve Makinesi")).toBe("exact");
  });

  it("never relaxes down to the generic noun", () => {
    expect(steps("cim bicme makinesi")).toEqual(["bicme makinesi"]);
    expect(steps("camasir makinesi")).toEqual([]);
    expect(steps("deri cuzdan")).toEqual(["cuzdan"]);
  });
});
