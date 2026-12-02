import { describe, expect, it } from "vitest";
import {
  type CandidateQuestion,
  decideClarification,
  entropy,
  type FacetProfileView,
  facetQuestions,
  type QuerySignals,
} from "./policy.ts";

const wideLaptop: FacetProfileView = {
  productCount: 40_000,
  priceP10: 800_000,
  priceP25: 1_500_000,
  priceP50: 2_500_000,
  priceP75: 4_000_000,
  priceP90: 6_000_000,
  topBrands: [
    { brand: "Lenovo", share: 0.2 },
    { brand: "HP", share: 0.18 },
    { brand: "Asus", share: 0.15 },
    { brand: "Acer", share: 0.1 },
  ],
  brandFill: 0.8,
  attributes: {
    ram: {
      fill: 0.7,
      values: [
        { value: "8 gb", share: 0.4 },
        { value: "16 gb", share: 0.4 },
      ],
    },
  },
};

const none: QuerySignals = {
  exactProduct: false,
  brand: false,
  budget: false,
  attributeCount: 0,
  purpose: false,
  urgency: false,
};
const fresh = { askedCount: 0, skippedThisTopic: false };
const useCase: CandidateQuestion = {
  facet: "use_case",
  source: "intent_model",
  shares: [0.3, 0.3, 0.2, 0.2],
  relevance: 1,
};

describe("entropy", () => {
  it("is 2 bits for four equal options and 0 for a single one", () => {
    expect(entropy([0.25, 0.25, 0.25, 0.25])).toBeCloseTo(2);
    expect(entropy([1])).toBe(0);
    expect(entropy([0, 0])).toBe(0);
  });
});

describe("facetQuestions", () => {
  it("derives budget, brand and attribute questions from the profile", () => {
    const facets = facetQuestions(wideLaptop, none).map((q) => q.facet);
    expect(facets).toEqual(expect.arrayContaining(["budget", "brand", "ram"]));
  });

  it("does not ask for a facet the query already states", () => {
    const facets = facetQuestions(wideLaptop, { ...none, budget: true, brand: true }).map(
      (q) => q.facet,
    );
    expect(facets).not.toContain("budget");
    expect(facets).not.toContain("brand");
  });

  it("skips budget when the price spread is narrow", () => {
    const narrow = { ...wideLaptop, priceP10: 1_000_000, priceP90: 2_000_000 };
    expect(facetQuestions(narrow, none).map((q) => q.facet)).not.toContain("budget");
  });
});

describe("decideClarification", () => {
  it("asks before searching on a broad query ('dizüstü bilgisayar')", () => {
    const decision = decideClarification({
      signals: none,
      session: fresh,
      profile: wideLaptop,
      modelQuestions: [useCase],
    });
    expect(decision.ask).toBe(true);
  });

  it("searches directly for an exact product or a specific query", () => {
    expect(
      decideClarification({
        signals: { ...none, exactProduct: true },
        session: fresh,
        profile: wideLaptop,
      }),
    ).toMatchObject({ ask: false, reason: "exact_product" });
    expect(
      decideClarification({
        signals: { ...none, brand: true, attributeCount: 1 },
        session: fresh,
        profile: wideLaptop,
      }),
    ).toMatchObject({ ask: false, reason: "specific" });
  });

  it("a budget alone or 'göster' alone does not guarantee clarity", () => {
    expect(
      decideClarification({
        signals: { ...none, budget: true },
        session: fresh,
        profile: wideLaptop,
        modelQuestions: [useCase],
      }).ask,
    ).toBe(true);
    expect(
      decideClarification({
        signals: { ...none, urgency: true },
        session: fresh,
        profile: wideLaptop,
        modelQuestions: [useCase],
      }).ask,
    ).toBe(true);
  });

  it("stops after the question limit, after skip, and for small categories", () => {
    expect(
      decideClarification({
        signals: none,
        session: { askedCount: 2, skippedThisTopic: false },
        profile: wideLaptop,
      }),
    ).toMatchObject({ ask: false, reason: "question_limit" });
    expect(
      decideClarification({
        signals: none,
        session: { askedCount: 0, skippedThisTopic: true },
        profile: wideLaptop,
      }),
    ).toMatchObject({ ask: false, reason: "skipped" });
    expect(
      decideClarification({
        signals: none,
        session: fresh,
        profile: { ...wideLaptop, productCount: 20 },
        modelQuestions: [useCase],
      }),
    ).toMatchObject({ ask: false, reason: "small_category" });
  });

  it("friction rises with each asked question and with urgency", () => {
    const second = decideClarification({
      signals: { ...none, urgency: true },
      session: { askedCount: 1, skippedThisTopic: false },
      profile: wideLaptop,
    });
    expect(second.ask).toBe(false);
  });

  it("without a profile or model question there is nothing to ask", () => {
    expect(decideClarification({ signals: none, session: fresh, profile: null })).toMatchObject({
      ask: false,
      reason: "no_question",
    });
  });
});
