/**
 * Tür etiketli iddia sözleşmesi (karar 0307): her tür kendi kuralıyla doğrulanır, geçersiz tek iddia yalnız kendini
 * düşürür, hesaplanan iddiaların metnini sunucu yazar, kesin performans çıkarımı geçmez.
 */
import { describe, expect, it } from "vitest";
import { type AdvisorItem, buildEvidence, type EvidenceContext } from "./evidence.ts";
import { advisorClaimsSchema, validateAdvisor } from "./validate.ts";

const card = (n: number, price: number, title: string): AdvisorItem => ({
  productId: 3000 + n,
  slug: `c-${n}`,
  title,
  brandName: "Game Garaj",
  merchantName: "Hepsiburada",
  minPrice: price * 100,
  offerCount: 1,
});

const base = buildEvidence([
  card(1, 81_855, "Game Garaj Slayer X5T Intel Core I5 13500HX 16GB Ram 1tb SSD RTX5050 16 inç"),
  card(2, 158_104, "Game Garaj Slayer R9M3D Ryzen 9 9955HX3D 64GB Ram 2tb SSD RTX5070 17 inç"),
  card(
    3,
    49_049,
    "Game Garaj Slayer Core I3 8GB Ram 512GB SSD RTX3050 15.6 inç Orijinal Garantili",
  ),
  card(4, 114_999, "Game Garaj Slayer Core I7 32GB Ram 1tb SSD RTX5060 16 inç"),
]);
const context = { ...base, budget: { minTry: null, maxTry: 100_000 } };
const QUERY = "100 bin tl altı oyun için dizüstü bilgisayar";

const claim = (over: Record<string, unknown>) => ({
  kind: "fact",
  text: null,
  evidence: [],
  need: null,
  compute: null,
  vs: null,
  ...over,
});
const pick = (item: string, claims: unknown[], over: Record<string, unknown> = {}) => ({
  item,
  label: "Öne çıkan seçim",
  caveat: null,
  evidence: [{ ref: "title", quote: "RTX5070" }],
  claims,
  ...over,
});
const out = (picks: unknown[], extra: Record<string, unknown> = {}) => ({
  summary: null,
  picks,
  notes: [],
  advice: null,
  follow_ups: [],
  ...extra,
});
const run = (
  picks: unknown[],
  extra: Record<string, unknown> = {},
  ctx: EvidenceContext = context,
) => validateAdvisor(out(picks, extra), ctx, { maxPicks: 4, query: QUERY });

const fact = claim({
  kind: "fact",
  text: "Başlığa göre 64GB Ram ve 2tb SSD içeriyor.",
  evidence: [{ ref: "title", quote: "64GB Ram 2tb SSD" }],
});

describe("fact", () => {
  it("accepts a verified product fact and rejects an unverified number", () => {
    const ok = run([pick("p2", [fact])]);
    expect(ok.view?.picks[0]?.claims?.[0]).toMatchObject({ kind: "fact" });
    const bad = run([
      pick("p2", [
        fact,
        claim({
          kind: "fact",
          text: "Başlığa göre 128GB Ram içeriyor.",
          evidence: [{ ref: "title", quote: "64GB Ram" }],
        }),
      ]),
    ]);
    expect(bad.view?.picks[0]?.claims).toHaveLength(1);
    expect(bad.rejected).toContain("claim:fact:number_without_evidence");
  });

  it("one invalid claim does not reject the pick or the other valid claims", () => {
    const verdict = run([
      pick("p2", [
        claim({
          kind: "fact",
          text: "Oyunlarda yüksek FPS verir.",
          evidence: [{ ref: "title", quote: "RTX5070" }],
        }),
        fact,
      ]),
    ]);
    expect(verdict.view?.picks).toHaveLength(1);
    expect(verdict.view?.picks[0]?.claims?.map((c) => c.kind)).toEqual(["fact"]);
    expect(verdict.rejected.some((r) => r.startsWith("claim:fact:unsupported_claim:fps"))).toBe(
      true,
    );
  });
});

describe("seller claims", () => {
  it("a seller wording is labelled, never presented as a verified fact", () => {
    const verdict = run([
      pick(
        "p3",
        [
          claim({
            kind: "fact",
            text: "Orijinal ve garantili bir üründür.",
            evidence: [{ ref: "title", quote: "Orijinal Garantili" }],
          }),
        ],
        { evidence: [{ ref: "title", quote: "RTX3050" }] },
      ),
    ]);
    const first = verdict.view?.picks[0]?.claims?.find((c) => c.kind === "seller");
    expect(first?.text).toBe("“Orijinal Garantili”");
    expect(verdict.view?.picks[0]?.reason).toContain("Satıcı ifadesi:");
  });

  it("seller kind without seller wording in the quote is rejected", () => {
    const verdict = run([
      pick("p2", [claim({ kind: "seller", evidence: [{ ref: "title", quote: "RTX5070" }] }), fact]),
    ]);
    expect(verdict.rejected).toContain("claim:seller:not_seller_wording");
    expect(verdict.view?.picks[0]?.claims?.map((c) => c.kind)).toEqual(["fact"]);
  });
});

describe("computed claims are written by the server", () => {
  it("price gap, price rank and budget fit come from data, not from the model", () => {
    const verdict = run([
      pick(
        "p1",
        [
          fact &&
            claim({
              kind: "fact",
              text: "Başlığa göre 16GB Ram içeriyor.",
              evidence: [{ ref: "title", quote: "16GB Ram" }],
            }),
          claim({ kind: "computed", compute: "price_gap", vs: "p2" }),
          claim({ kind: "computed", compute: "budget_fit" }),
        ],
        { evidence: [{ ref: "title", quote: "RTX5050" }] },
      ),
    ]);
    const texts = verdict.view?.picks[0]?.claims?.map((c) => c.text) ?? [];
    expect(texts.some((t) => t.includes("76.249 TL daha düşük fiyatlı"))).toBe(true);
    expect(texts.some((t) => t.includes("100.000 TL üst sınırın altında"))).toBe(true);
  });

  it("budget_fit without a user budget is rejected; unknown op is rejected", () => {
    const noBudget = { items: base.items, tier: base.tier };
    const verdict = run(
      [pick("p2", [fact, claim({ kind: "computed", compute: "budget_fit" })])],
      {},
      noBudget,
    );
    expect(verdict.rejected).toContain("claim:computed:compute_no_budget");
    const rank = run([pick("p2", [fact, claim({ kind: "computed", compute: "price_rank" })])]);
    expect(rank.view?.picks[0]?.claims?.some((c) => c.text.includes("en yükseği"))).toBe(true);
    const bad = run([pick("p2", [fact, claim({ kind: "computed", compute: "price_magic" })])]);
    expect(bad.rejected).toContain("claim:computed:op_unknown");
  });
});

describe("inference (conditional)", () => {
  const inference = (text: string, over: Record<string, unknown> = {}) =>
    claim({
      kind: "inference",
      text,
      evidence: [{ ref: "title", quote: "RTX5070" }],
      need: "oyun için",
      ...over,
    });

  it("accepts a hedged inference tied to a product quote and a user need", () => {
    const verdict = run([
      pick("p2", [
        inference(
          "Başlıktaki RTX5070, oyun amacına RTX5050'den daha üst bir ekran kartı sınıfı görünüyor.",
        ),
      ]),
    ]);
    expect(verdict.view?.picks[0]?.claims?.[0]?.kind).toBe("inference");
    expect(verdict.view?.picks[0]?.reason).toContain("Çıkarım:");
  });

  it("rejects an unhedged conclusion, an ungrounded need and hard-risk claims", () => {
    const cases: [string, Record<string, unknown>, string][] = [
      ["RTX5070 oyunlarda kesin daha iyi bir kart.", {}, "claim:inference:not_conditional"],
      [
        "RTX5070 oyun için işine yarayabilir.",
        { need: "pil ömrü uzun olsun" },
        "claim:inference:need_not_in_query",
      ],
      ["RTX5070 ile oyunlarda yüksek FPS olabilir.", {}, "claim:inference:unsupported_claim:fps"],
      [
        "RTX5070 oyun için uzun süre dayanıklı olabilir.",
        {},
        "claim:inference:unsupported_claim:longevity",
      ],
      ["RTX5070 oyun için 240 FPS olabilir.", {}, "claim:inference:unsupported_claim:fps"],
    ];
    for (const [text, over, code] of cases) {
      const verdict = run([pick("p2", [inference(text, over), fact])]);
      expect(verdict.rejected, text).toContain(code);
      expect(
        verdict.view?.picks[0]?.claims?.map((c) => c.kind),
        text,
      ).toEqual(["fact"]);
    }
  });

  it("allows a soft quality word only when the user's own need contains it", () => {
    const ctxQuery = validateAdvisor(
      out([
        pick("p2", [
          fact,
          inference("Başlıktaki RTX5070, oyun performansı beklentisi için daha uygun görünüyor.", {
            need: "oyun",
          }),
        ]),
      ]),
      context,
      { maxPicks: 4, query: "oyun performansı yüksek laptop" },
    );
    expect(ctxQuery.view?.picks[0]?.claims?.map((c) => c.kind)).toEqual(["fact", "inference"]);
    const without = run([
      pick("p2", [
        fact,
        inference("Başlıktaki RTX5070, yüksek performans için daha uygun görünüyor."),
      ]),
    ]);
    expect(without.rejected).toContain("claim:inference:unsupported_claim:performance");
  });
});

describe("general knowledge, advice and unknown", () => {
  it("general knowledge is anchored to a product quote and may not rate the product", () => {
    const ok = run([
      pick("p2", [
        fact,
        claim({
          kind: "general",
          text: "Ekran kartı model numarası yükseldikçe genellikle üst sınıfa geçilir.",
          evidence: [{ ref: "title", quote: "RTX5070" }],
        }),
      ]),
    ]);
    expect(ok.view?.picks[0]?.reason).toContain("Genel bilgi:");
    const bad = run([
      pick("p2", [
        fact,
        claim({
          kind: "general",
          text: "Bu kart akıcı performans sağlar.",
          evidence: [{ ref: "title", quote: "RTX5070" }],
        }),
        claim({ kind: "general", text: "Ekran kartı önemlidir.", evidence: [] }),
      ]),
    ]);
    expect(bad.rejected).toContain("claim:general:unsupported_claim:performance");
    expect(bad.rejected).toContain("claim:general:no_anchor");
  });

  it("advice needs a need quote from the query; unknown must state an absence", () => {
    const verdict = run([
      pick("p2", [
        fact,
        claim({
          kind: "advice",
          text: "Bütçeniz yeterliyse ek bellek için bu seçenek mantıklı olabilir.",
          need: "100 bin tl altı",
        }),
        claim({ kind: "advice", text: "Hemen alın.", need: "acele" }),
        claim({ kind: "unknown", text: "Bu ürün harika." }),
        claim({ kind: "unknown", text: "Başlıkta pil süresi belirtilmemiş." }),
      ]),
    ]);
    const kinds = verdict.view?.picks[0]?.claims?.map((c) => c.kind);
    expect(kinds).toEqual(["fact", "advice", "unknown"]);
    expect(verdict.rejected).toContain("claim:advice:need_not_in_query");
    expect(verdict.rejected).toContain("claim:unknown:not_an_unknown");
  });
});

describe("assembled fallback and whole-answer survival", () => {
  it("keeps a pick whose model claims all failed when the decision evidence verifies", () => {
    const verdict = run([
      pick("p2", [
        claim({
          kind: "fact",
          text: "Yüksek FPS sunar.",
          evidence: [{ ref: "title", quote: "RTX5070" }],
        }),
      ]),
    ]);
    const claims = verdict.view?.picks[0]?.claims ?? [];
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ kind: "fact", assembled: true });
    expect(claims[0]?.text).toContain("RTX5070");
  });

  it("drops a pick only when nothing about it can be verified", () => {
    const verdict = run([
      pick(
        "p2",
        [
          claim({
            kind: "fact",
            text: "Yüksek FPS sunar.",
            evidence: [{ ref: "title", quote: "uydurma" }],
          }),
        ],
        {
          evidence: [{ ref: "title", quote: "uydurma" }],
        },
      ),
      pick(
        "p1",
        [
          {
            kind: "fact",
            text: "Başlığa göre 16GB Ram içeriyor.",
            evidence: [{ ref: "title", quote: "16GB Ram" }],
          },
        ],
        {
          evidence: [{ ref: "title", quote: "RTX5050" }],
        },
      ),
    ]);
    expect(verdict.view?.picks.map((p) => p.item)).toEqual(["p1"]);
  });

  it("a bad advice string does not remove valid picks; ids in advice become names", () => {
    const verdict = run([pick("p2", [fact])], {
      advice: "Bütçe öncelikliyse p1, ek bellek istiyorsan p2 mantıklı.",
    });
    expect(verdict.view?.advice).toContain("Game Garaj Slayer");
    expect(verdict.view?.advice).not.toMatch(/\bp\d\b/);
    const bad = run([pick("p2", [fact])], { advice: "Tam 50 bin TL verip alın." });
    expect(bad.view?.advice).toBeNull();
    expect(bad.view?.picks).toHaveLength(1);
  });

  it("legacy picks (reason + evidence) still validate", () => {
    const legacy = validateAdvisor(
      out([
        {
          item: "p2",
          label: "Öne çıkan seçim",
          reason: "Başlığa göre 64GB Ram ve 2tb SSD içeriyor.",
          caveat: null,
          evidence: [{ ref: "title", quote: "64GB Ram 2tb SSD" }],
        },
      ]),
      context,
      { maxPicks: 4, query: QUERY },
    );
    expect(legacy.view?.picks[0]?.claims).toBeUndefined();
    expect(legacy.view?.picks[0]?.reason).toContain("64GB");
  });
});

describe("claims schema", () => {
  it("restricts kinds, computed ops and item references; claim count follows evidence tier", () => {
    const schema = advisorClaimsSchema(3, context) as {
      properties: {
        picks: {
          items: {
            properties: {
              claims: { maxItems: number; items: { properties: Record<string, unknown> } };
            };
          };
        };
      };
    };
    const claims = schema.properties.picks.items.properties.claims;
    expect(claims.maxItems).toBe(3);
    expect(JSON.stringify(claims.items.properties.kind)).toContain("inference");
    expect(JSON.stringify(claims.items.properties.compute)).toContain("budget_fit");
    expect(JSON.stringify(claims.items.properties.vs)).toContain("p4");
  });
});
