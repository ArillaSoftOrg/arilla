import { describe, expect, it } from "vitest";
import { fallbackTurn, type InterpretRequest } from "./interpreter.ts";

function pick(label: string) {
  const request = {
    messages: [
      { role: "user", kind: "text", text: "akıllı telefon" },
      { role: "user", kind: "option", text: label },
    ],
    currentIntent: null,
    input: { kind: "option", value: "band", label },
  } as unknown as InterpretRequest;
  return fallbackTurn(request);
}

describe("model-less fallback keeps budget options out of the query", () => {
  it.each([
    ["10.000 - 25.000 TL", 10000, 25000],
    ["10.000 TL altı", undefined, 10000],
    ["25.000 TL üzeri", 25000, undefined],
  ])("%s becomes a price filter", (label, min, max) => {
    const turn = pick(label);
    if (turn.action !== "search") throw new Error("expected search");
    expect(turn.intent.query).toBe("akıllı telefon");
    expect(turn.intent.priceMin).toBe(min);
    expect(turn.intent.priceMax).toBe(max);
  });

  it("keeps a non-price option as query text", () => {
    const turn = pick("Akıllı saat");
    if (turn.action !== "search") throw new Error("expected search");
    expect(turn.intent.query).toContain("Akıllı saat");
  });
});
