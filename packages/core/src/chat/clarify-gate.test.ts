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
