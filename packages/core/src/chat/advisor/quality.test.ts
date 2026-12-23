/**
 * Danışman kalite regresyonu (karar 0302): aynı kanıt kümesi, önceden kaydedilmiş farklı ham model
 * çıktıları. "Önce" = başlığı tekrarlayan/uydurma çıktılar, "sonra" = kanıta bağlı gerekçeler.
 * Yeni geliştirmeler bu ölçüleri bozarsa test kırılır.
 */
import { describe, expect, it } from "vitest";
import { type AdvisorItem, buildEvidence } from "./evidence.ts";
import { isGenericReason, scoreAdvisorOutput } from "./quality.ts";

const card = (n: number, price: number, title: string, store = "Hepsiburada"): AdvisorItem => ({
  productId: 2000 + n,
  slug: `q-${n}`,
  title,
  brandName: "Game Garaj",
  merchantName: store,
  minPrice: price * 100,
  offerCount: 1,
});

const context = buildEvidence([
  card(1, 81_855, "Game Garaj Slayer X5T Intel Core I5 13500HX 16GB Ram 1tb SSD RTX5050 16 inç"),
  card(2, 158_104, "Game Garaj Slayer R9M3D Ryzen 9 9955HX3D 64GB Ram 2tb SSD RTX5070 17 inç"),
  card(3, 49_049, "Game Garaj Slayer 8GB Ram 512GB SSD RTX3050 15.6 inç", "Trendyol"),
  card(4, 114_999, "Game Garaj Slayer Core I7 32GB Ram 1tb SSD RTX5060 16 inç"),
]);

const out = (picks: unknown[], extra: Record<string, unknown> = {}) => ({
  summary: null,
  picks,
  notes: [],
  advice: null,
  follow_ups: [],
  ...extra,
});

const advised = out([
  {
    item: "p2",
    label: "Üst seviye konfigürasyon",
    reason:
      "Başlığa göre 64 GB RAM, 2 TB SSD ve RTX5070 içeriyor; p1'e göre 76.249 TL daha pahalı, fark ek 48 GB RAM ve bir üst ekran kartı.",
    caveat: null,
    evidence: [
      { ref: "title", quote: "64GB Ram 2tb SSD RTX5070" },
      { ref: "price", quote: "158104" },
    ],
  },
  {
    item: "p1",
    label: "Giriş seviyesi",
    reason: "Başlığa göre RTX5050 ve 16GB Ram içeriyor; p2'den 76.249 TL daha uygun fiyatlı.",
    caveat: null,
    evidence: [
      { ref: "title", quote: "16GB Ram 1tb SSD RTX5050" },
      { ref: "price", quote: "81855" },
    ],
  },
]);

const parrot = out([
  {
    item: "p1",
    label: "Öne çıkan seçim",
    reason: "Game Garaj Slayer X5T Intel Core I5 13500HX 16GB Ram 1tb SSD RTX5050 16 inç.",
    caveat: null,
    evidence: [{ ref: "title", quote: "Slayer X5T Intel Core I5 13500HX" }],
  },
]);

const hallucinated = out([
  {
    item: "p9",
    label: "En iyi",
    reason: "Oyunlarda yüksek FPS ve akıcı performans sunar, pil ömrü uzundur.",
    caveat: null,
    evidence: [{ ref: "title", quote: "yüksek FPS" }],
  },
]);

const mixed = out([...(advised.picks as unknown[]), (hallucinated.picks as unknown[])[0]]);

describe("advisor answer quality metrics", () => {
  const opts = { maxPicks: 4, query: "dizüstü bilgisayar oyun" };

  it("grounded, comparative advice is proactive and informative", () => {
    const score = scoreAdvisorOutput(advised, context, opts);
    expect(score).toMatchObject({
      proposed: 2,
      shown: 2,
      wrongRef: 0,
      generic: 0,
      informative: 2,
      proactive: true,
      wholesaleRejected: false,
    });
  });

  it("a title-parrot answer is counted as generic, not as informative advice", () => {
    const score = scoreAdvisorOutput(parrot, context, opts);
    expect(score.generic).toBe(score.shown);
    expect(score.informative).toBe(0);
  });

  it("hallucinated picks are rejected and counted as wrong refs / unsupported claims", () => {
    const score = scoreAdvisorOutput(hallucinated, context, opts);
    expect(score.shown).toBe(0);
    expect(score.wrongRef).toBe(1);
    expect(score.unsupported).toBeGreaterThan(0);
    expect(score.wholesaleRejected).toBe(true);
    expect(score.proactive).toBe(false);
  });

  it("valid picks survive when one pick in the same answer is invalid (no wholesale rejection)", () => {
    const score = scoreAdvisorOutput(mixed, context, opts);
    expect(score.shown).toBe(2);
    expect(score.wrongRef).toBe(1);
    expect(score.unsupported).toBeGreaterThan(0);
    expect(score.wholesaleRejected).toBe(false);
  });

  it("generic detector separates title restatement from added information", () => {
    const title = "Game Garaj Slayer X5T 16GB Ram 1tb SSD RTX5050";
    expect(isGenericReason("Game Garaj Slayer X5T 16GB Ram 1tb SSD RTX5050.", title)).toBe(true);
    expect(
      isGenericReason(
        "Başlığa göre RTX5050 içeriyor; p2'den 76.249 TL daha ucuz, fark ek bellek ve ekran kartı.",
        title,
      ),
    ).toBe(false);
  });
});
