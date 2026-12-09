import { describe, expect, it } from "vitest";
import type { FacetProfileView } from "../clarification/policy.ts";
import {
  BUDGET_QUESTION_ID,
  budgetQuestion,
  clarifyPolicyMode,
  gateTurn,
  roundTl,
  signalsFromTurn,
} from "./clarify-gate.ts";
import type { ModelTurn } from "./contract.ts";
import type { InterpretRequest } from "./interpreter.ts";

const profile: FacetProfileView = {
  productCount: 50_000,
  priceP10: 30_000,
  priceP25: 120_000,
  priceP50: 450_000,
  priceP75: 1_480_000,
  priceP90: 3_500_000,
  topBrands: [],
  brandFill: 0,
  attributes: {},
};

const request = (text: string, extra: Partial<InterpretRequest> = {}): InterpretRequest => ({
  messages: [{ role: "user", kind: "text", text }],
  currentIntent: null,
  pendingQuestion: null,
  clarifyCount: 0,
  input: { kind: "text", text },
  ...extra,
});

const search = (intent: Record<string, unknown> = {}): ModelTurn => ({
  action: "search",
  message: "Arıyorum.",
  intent: { reset: false, clear: false, remove: [], query: "laptop", ...intent },
});

const clarify: ModelTurn = {
  action: "clarify",
  message: "Ne için kullanacaksın?",
  question: {
    id: "kullanim",
    title: "Kullanım amacı?",
    options: [
      { label: "Oyun", value: "oyun" },
      { label: "Ofis", value: "ofis" },
    ],
    allowCustomAnswer: true,
    skippable: true,
  },
};

describe("clarify gate helpers", () => {
  it("reads the mode flag", () => {
    expect(clarifyPolicyMode({})).toBe("off");
    expect(clarifyPolicyMode({ CHAT_CLARIFY_POLICY: "shadow" })).toBe("shadow");
    expect(clarifyPolicyMode({ CHAT_CLARIFY_POLICY: "on" })).toBe("on");
    expect(clarifyPolicyMode({ CHAT_CLARIFY_POLICY: "yes" })).toBe("off");
  });

  it("extracts signals; a budget or 'göster' alone is not specificity", () => {
    expect(signalsFromTurn("lenovo ideapad 15iah8", search()).exactProduct).toBe(true);
    expect(signalsFromTurn("8806094937045", search()).exactProduct).toBe(true);
    const s = signalsFromTurn("laptop göster", search({ priceMax: 30000 }));
    expect(s).toMatchObject({
      exactProduct: false,
      budget: true,
      urgency: true,
      attributeCount: 0,
    });
  });

  it("rounds TL to two significant digits and builds ordered budget bands", () => {
    expect(roundTl(1_480_000)).toBe(15_000);
    expect(roundTl(120_000)).toBe(1_200);
    const q = budgetQuestion(profile);
    expect(q?.id).toBe(BUDGET_QUESTION_ID);
    expect(q?.options.map((o) => o.value)).toEqual(["0-1200", "1200-4500", "4500-15000", "15000-"]);
    expect(q?.options[0]?.label).toBe("1.200 TL altı");
    expect(budgetQuestion({ ...profile, priceP25: 450_000 })).toBeNull();
  });
});

describe("gateTurn", () => {
  it("asks a budget question on a broad new search when the flag is on", () => {
    const result = gateTurn({ turn: search(), request: request("laptop"), profile, mode: "on" });
    expect(result.action).toBe("asked_budget");
    expect(result.turn.action).toBe("clarify");
  });

  it("shadow mode records the same decision but keeps the model turn", () => {
    const turn = search();
    const result = gateTurn({ turn, request: request("laptop"), profile, mode: "shadow" });
    expect(result.action).toBe("asked_budget");
    expect(result.turn).toBe(turn);
  });

  it("does not ask when the query already has a budget or is specific", () => {
    expect(
      gateTurn({
        turn: search({ priceMax: 30000, colors: ["siyah"], brand: "Lenovo" }),
        request: request("siyah lenovo laptop 30 bin altı"),
        profile,
        mode: "on",
      }).action,
    ).toBe("kept");
  });

  it("suppresses a model question for an exact product and searches directly", () => {
    const result = gateTurn({
      turn: clarify,
      request: request("lenovo ideapad slim 3 15iah8"),
      profile: null,
      mode: "on",
    });
    expect(result.action).toBe("suppressed_clarify");
    expect(result.turn.action).toBe("search");
  });

  it("keeps the model question on a broad query", () => {
    expect(
      gateTurn({ turn: clarify, request: request("bilgisayar"), profile, mode: "on" }).action,
    ).toBe("kept");
  });

  it("never touches option/skip answers, refinements or answers", () => {
    const option = request("Oyun", {
      input: { kind: "option", questionId: "k", value: "oyun", label: "Oyun" },
    });
    expect(gateTurn({ turn: search(), request: option, profile, mode: "on" }).action).toBe(
      "not_applicable",
    );
    const refine = gateTurn({
      turn: search({ relation: "refine" }),
      request: request("daha ucuz", {
        currentIntent: {
          query: "laptop",
          category: null,
          brand: null,
          excludeBrands: [],
          colors: [],
          size: null,
          priceMin: null,
          priceMax: null,
          attributes: {},
          sort: null,
        },
      }),
      profile,
      mode: "on",
    });
    expect(refine.action).toBe("kept");
  });
});

describe("model suggested question (plan F2, C)", () => {
  const suggest = (
    facet: "use_case" | "style" | "type" | "recipient" | "occasion",
    labels: string[],
    intent: Record<string, unknown> = {},
  ): ModelTurn => ({
    action: "search",
    message: "Arıyorum.",
    intent: { reset: false, clear: false, remove: [], query: "laptop", ...intent },
    suggestedQuestion: {
      facet,
      question: {
        id: `model_${facet}`,
        title: "Ne için kullanacaksın?",
        options: labels.map((label) => ({ label, value: label.toLowerCase() })),
        allowCustomAnswer: true,
        skippable: true,
      },
    },
  });

  it("asks the model's use-case question on a broad new search (dizüstü bilgisayar)", () => {
    const turn = suggest("use_case", ["Oyun", "Ofis", "Okul", "Tasarım"]);
    const result = gateTurn({ turn, request: request("dizüstü bilgisayar"), profile, mode: "on" });
    expect(result.action).toBe("asked_model");
    expect(result.turn.action).toBe("clarify");
    if (result.turn.action === "clarify") expect(result.turn.question.id).toBe("model_use_case");
  });

  it("asks a type question without a category profile (hediye)", () => {
    const turn = suggest("type", ["Takı", "Parfüm", "Elektronik", "Kitap"], { query: "hediye" });
    const result = gateTurn({ turn, request: request("hediye"), profile: null, mode: "on" });
    expect(result.action).toBe("asked_model");
  });

  it("asks a recipient question for a vague gift need (karar 0262)", () => {
    const turn = suggest("recipient", ["Anne", "Partner", "Arkadaş", "Çocuk"], { query: "hediye" });
    const result = gateTurn({
      turn,
      request: request("hediye arıyorum"),
      profile: null,
      mode: "on",
    });
    expect(result.action).toBe("asked_model");
    if (result.turn.action === "clarify") {
      expect(result.turn.question.id).toBe("model_recipient");
    }
  });

  it("asks an occasion question for a vague gift need (karar 0262)", () => {
    const turn = suggest("occasion", ["Doğum günü", "Yıl dönümü", "Yeni ev"], { query: "hediye" });
    const result = gateTurn({
      turn,
      request: request("hediye arıyorum"),
      profile: null,
      mode: "on",
    });
    expect(result.action).toBe("asked_model");
  });

  it("asks a use-case question for parfüm", () => {
    const turn = suggest("use_case", ["Günlük", "Özel gün", "Hediye"], { query: "parfüm" });
    const result = gateTurn({ turn, request: request("parfüm"), profile: null, mode: "on" });
    expect(result.action).toBe("asked_model");
  });

  it("never asks for an exact product (iphone 15 128 gb)", () => {
    const turn = suggest("use_case", ["Oyun", "Fotoğraf", "Günlük"], {
      query: "iphone 15",
      brand: "Apple",
      attributes: { storage: "128 gb" },
      size: "128 gb",
    });
    const result = gateTurn({ turn, request: request("iphone 15 128 gb"), profile, mode: "on" });
    expect(result.action).toBe("kept");
    expect(result.turn.action).toBe("search");
  });

  it("drops the use-case suggestion when the user already gave a purpose", () => {
    const turn = suggest("use_case", ["Oyun", "Ofis", "Okul", "Tasarım"]);
    const result = gateTurn({
      turn,
      request: request("oyun için laptop"),
      profile: null,
      mode: "on",
    });
    expect(result.action).not.toBe("asked_model");
  });

  it("does not ask on a refinement of the current search", () => {
    const turn = suggest("use_case", ["Oyun", "Ofis", "Okul", "Tasarım"]);
    const result = gateTurn({
      turn,
      request: request("daha hafif olsun", {
        currentIntent: { query: "laptop" } as InterpretRequest["currentIntent"],
      }),
      profile,
      mode: "on",
    });
    expect(result.action).not.toBe("asked_model");
  });
});
