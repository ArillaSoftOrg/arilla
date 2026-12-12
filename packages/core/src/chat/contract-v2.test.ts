import { describe, expect, it } from "vitest";
import {
  buildModelTurnSchema,
  parseClarifyQuestion,
  parseFacetName,
  parseModelTurn,
  parseSuggestedQuestion,
  stripTransitionPhrases as stripTransition,
} from "./contract.ts";

const base = {
  id: "q1",
  title: "Hangisi?",
  options: [
    { label: "A", value: "a" },
    { label: "B", value: "b" },
  ],
};

describe("clarify question contract v2 (decision 0283)", () => {
  it("parses a legacy question exactly as before (no v2 fields)", () => {
    expect(parseClarifyQuestion(base)).toEqual({
      id: "q1",
      title: "Hangisi?",
      options: [
        { label: "A", value: "a" },
        { label: "B", value: "b" },
      ],
      allowCustomAnswer: true,
      skippable: true,
    });
  });

  it("keeps facet, mode, importance and per-option hints, clamped", () => {
    const parsed = parseClarifyQuestion({
      ...base,
      facet: "Use Case",
      mode: "multi",
      importance: 7,
      options: [
        { label: "A", value: "a", share: 0.4 },
        { label: "Fark etmez", value: "any", any: true, share: -3 },
      ],
    });
    expect(parsed?.facet).toBe("use_case");
    expect(parsed?.mode).toBe("multi");
    expect(parsed?.importance).toBe(1);
    expect(parsed?.options[0]?.share).toBe(0.4);
    expect(parsed?.options[1]).toMatchObject({ any: true, share: 0 });
  });

  it("ignores an invalid mode or facet name without rejecting the question", () => {
    const parsed = parseClarifyQuestion({ ...base, facet: "!!", mode: "weird" });
    expect(parsed).not.toBeNull();
    expect(parsed?.facet).toBeUndefined();
    expect(parsed?.mode).toBeUndefined();
  });

  it("allows an option-less question only in open mode", () => {
    expect(parseClarifyQuestion({ ...base, options: [] })).toBeNull();
    expect(parseClarifyQuestion({ ...base, options: [], mode: "open" })?.options).toEqual([]);
    expect(parseClarifyQuestion({ ...base, options: [], mode: "single" })).toBeNull();
  });

  it("accepts any well-formed facet name in a suggested question, not a fixed list", () => {
    const suggested = parseSuggestedQuestion({
      facet: "scent_family",
      title: "Hangi koku?",
      options: [
        { label: "Odunsu", value: "w" },
        { label: "Taze", value: "f" },
      ],
    });
    expect(suggested?.facet).toBe("scent_family");
    expect(suggested?.question.facet).toBe("scent_family");
    expect(parseSuggestedQuestion({ ...base, facet: "Bad Name!!" })).toBeNull();
  });

  it("normalises facet names", () => {
    expect(parseFacetName(" Use-Case ")).toBe("use_case");
    expect(parseFacetName("1x")).toBeNull();
    expect(parseFacetName(5)).toBeNull();
  });

  it("round-trips a model turn carrying v2 hints", () => {
    const parsed = parseModelTurn({
      action: "clarify",
      message: "Bir şey soreyım.",
      question: { ...base, facet: "type", mode: "single", importance: 0.8 },
      intent: null,
    });
    expect(parsed.ok && parsed.turn.action === "clarify" && parsed.turn.question.facet).toBe(
      "type",
    );
  });

  it("leaves the model schema untouched unless clarifyV2 is on", () => {
    const off = JSON.stringify(buildModelTurnSchema({ suggestedQuestion: true }));
    const on = JSON.stringify(buildModelTurnSchema({ suggestedQuestion: true, clarifyV2: true }));
    expect(off).not.toContain('"importance"');
    expect(off).not.toContain('"share"');
    expect(on).toContain('"importance"');
    expect(on).toContain('"share"');
    expect(off).toBe(JSON.stringify(buildModelTurnSchema({ suggestedQuestion: true })));
  });
});

describe("stripTransitionPhrases (karar 0283)", () => {
  it("mekanik gecis cumlesini atar, dogal cumleyi korur", () => {
    expect(stripTransition("Farklı bir kategoriye geçiyorum. iPhone modellerine bakıyorum.")).toBe(
      "iPhone modellerine bakıyorum.",
    );
  });
  it("hedefli gecis cumlesini de atar (gercek model ciktisi)", () => {
    expect(
      stripTransition(
        "Farklı bir konuya, bilgisayarlara geçiyorum. İhtiyacına uygun modelleri listelemeye başlıyorum.",
      ),
    ).toBe("İhtiyacına uygun modelleri listelemeye başlıyorum.");
  });
  it("yalniz gecis cumlesi ise yedek metin verir", () => {
    expect(stripTransition("Yeni bir konuya geçelim.")).toBe("Aramanı güncelledim.");
  });
});
