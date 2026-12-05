/**
 * Netlestirme politikasinin taslak setteki olcumu (plan F2, C-3). Model cagrisi YOK: modelin arama
 * yamasi metinden deterministik olarak taklit edilir (bilinen marka, renk, beden/olcu). Model her
 * genis sorguda 4 secenekli kullanim amaci sorusu onerir varsayilir (en kotu durum: hep oneri).
 * Etiketler taslaktir (`review: "human"` vakalari ayri raporlanir); olcut: gereksiz soru <= %10,
 * gerekli soru kacirma <= %15.
 */
import { describe, expect, it } from "vitest";
import { gateTurn } from "../../chat/clarify-gate.ts";
import type { ModelTurn } from "../../chat/contract.ts";
import type { InterpretRequest } from "../../chat/interpreter.ts";
import type { FacetProfileView } from "../policy.ts";
import { CLARIFY_POLICY_SET } from "./policy-set.ts";

/** Modelin cikaracagi markalar (yalniz bu setteki yuzeyler). */
const BRANDS =
  /\b(lenovo|hp|dior|nike|adidas|ls2|dyson|la roche posay|iphone|apple|airpods|philips|stanley|samsung|xiaomi|asus|apple|msi|chanel|ikea|bosch)\b/i;
const COLORS = /\b(beyaz|siyah|kırmızı|mavi|yeşil|gri|pembe|bej|lacivert)\b/i;
const SIZE = /\b(xs|s|m|l|xl|xxl|\d{2})\s?beden\b|\b\d{2,3}\s?x\s?\d{2,3}\b|\b(3[5-9]|4[0-6])\b$/i;
const MATERIAL = /\b(deri|pamuk|ahşap|metal|odunsu|çiçeksi|ergonomik|kablosuz|rtx|spf)\b/i;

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

function simulatedTurn(q: string): ModelTurn {
  const brand = BRANDS.exec(q)?.[1] ?? null;
  const attributes: Record<string, string> = {};
  if (MATERIAL.test(q)) attributes.material = MATERIAL.exec(q)?.[1] ?? "";
  const price = /(\d+)\s*(bin)?\s*tl/i.exec(q);
  return {
    action: "search",
    message: "Arıyorum.",
    intent: {
      reset: true,
      clear: false,
      remove: [],
      query: q,
      ...(brand ? { brand } : {}),
      ...(COLORS.test(q) ? { colors: [COLORS.exec(q)?.[1] ?? ""] } : {}),
      ...(SIZE.test(q) ? { size: SIZE.exec(q)?.[0] ?? "" } : {}),
      ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
      ...(price ? { priceMax: Number(price[1]) * (price[2] ? 1000 : 1) } : {}),
    },
    suggestedQuestion: {
      facet: "use_case",
      question: {
        id: "model_use_case",
        title: "Ne için?",
        options: ["a", "b", "c", "d"].map((value) => ({ label: value, value })),
        allowCustomAnswer: true,
        skippable: true,
      },
    },
  };
}

const request = (q: string): InterpretRequest => ({
  messages: [{ role: "user", kind: "text", text: q }],
  currentIntent: null,
  pendingQuestion: null,
  clarifyCount: 0,
  input: { kind: "text", text: q },
});

function rates(cases: typeof CLARIFY_POLICY_SET) {
  let unnecessary = 0;
  let missed = 0;
  const search = cases.filter((c) => c.label === "search");
  const ask = cases.filter((c) => c.label === "ask");
  const wrong: string[] = [];
  for (const item of cases) {
    const result = gateTurn({
      turn: simulatedTurn(item.q),
      request: request(item.q),
      profile,
      mode: "on",
    });
    const asked = result.turn.action === "clarify";
    if (item.label === "search" && asked) {
      unnecessary += 1;
      wrong.push(`+${item.id}`);
    }
    if (item.label === "ask" && !asked) {
      missed += 1;
      wrong.push(`-${item.id}`);
    }
  }
  return {
    unnecessary: search.length ? unnecessary / search.length : 0,
    missed: ask.length ? missed / ask.length : 0,
    wrong,
  };
}

describe("clarification policy on the draft set (plan F2, C-3)", () => {
  it("meets the draft thresholds with the model suggesting a question every time", () => {
    const all = rates(CLARIFY_POLICY_SET);
    const draft = rates(CLARIFY_POLICY_SET.filter((c) => c.review === "draft"));
    console.info(
      `[policy-eval] all unnecessary=${(all.unnecessary * 100).toFixed(1)}% missed=${(all.missed * 100).toFixed(1)}% | draft unnecessary=${(draft.unnecessary * 100).toFixed(1)}% missed=${(draft.missed * 100).toFixed(1)}% | ${all.wrong.join(" ")}`,
    );
    expect(draft.unnecessary).toBeLessThanOrEqual(0.1);
    expect(draft.missed).toBeLessThanOrEqual(0.15);
  });
});
