/**
 * Faz C-1 ölçümünün (karar 0322) güncel `main` kodu ve kayıtlı veriyle YENİDEN DEĞERLENDİRMESİ + merkezi karar
 * (karar 0357) için çevrimdışı kalibrasyon. Veri: dondurulmuş kapı baseline'ı (51 sorgu, 306 ürünlük katalog,
 * `ai_preliminary` etiketler = insan onaylı DEĞİL). DB, ağ ve model YOK.
 *
 * SINIRLAR (dürüstçe): kayıtlı kartlar `match.tier`, `relaxed`, sonuç kipi ve `truncated` taşımaz; bu yüzden tüm
 * kartlar `exact` varsayılır (ALT SINIR). C-1'in DB'li ölçümü (328 koşu: normal, bütçe %25, bütçe tabanı, kesilme)
 * burada yeniden koşturulamaz (üretim benzeri Postgres gerekir); bu test onun kayıtlı veriyle yeniden üretilebilen
 * kısmıdır. Sayılar kanıt değil, önce/sonra karşılaştırması içindir (karar 0304).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LABEL_QUERIES } from "../search/eval/benchmark/label-queries.ts";
import { judgeLabeled, type LabeledProduct } from "../search/eval/benchmark/labels.ts";
import { assessCatalogAdequacy, type CatalogAdequacy } from "../web-search/live-adequacy.ts";
import {
  DEFAULT_DISCOVERY_POLICY,
  type DiscoveryInput,
  decideExternalDiscovery,
} from "./decide.ts";
import { assessIdentity, deriveWantedIdentity } from "./identity.ts";
import { IDENTITY_SCENARIOS } from "./identity-scenarios.ts";

const fixture = (name: string) =>
  JSON.parse(
    readFileSync(new URL(`../search/eval/benchmark/fixtures/${name}`, import.meta.url), "utf8"),
  );
interface Card {
  productId: number;
  tier: string;
  title: string;
}
interface Row {
  id: string;
  class: string;
  cards: Card[];
}
const rows = (fixture("gate-baseline.json") as { rows: Row[] }).rows;
const catalog = new Map<number, LabeledProduct>(
  (fixture("labeled-catalog.json") as { products: LabeledProduct[] }).products.map((p) => [
    p.id,
    p,
  ]),
);
const queries = new Map(LABEL_QUERIES.map((q) => [q.id, q]));
const evaluated = rows.filter((r) => queries.has(r.id));

const policy = { ...DEFAULT_DISCOVERY_POLICY, autoEnabled: true };
const AVAILABLE = { shopping: true, grounding: true, autoQuota: null } as const;
const GUARDS = {
  turnAlreadyDecided: false,
  requestKeySeen: false,
  conversationCalls: 0,
  conversationCap: 99,
} as const;

type Truth = "adequate" | "thin" | "inadequate";
const truthOf = (n: number): Truth => (n >= 3 ? "adequate" : n >= 1 ? "thin" : "inadequate");

function truthCount(row: Row, maxKurus: number | null): number {
  const q = queries.get(row.id);
  if (!q) throw new Error(row.id);
  return row.cards.filter((c) => {
    const p = catalog.get(c.productId);
    if (!p) return false;
    const j = judgeLabeled(q.expect, p);
    if (!j.typeOk || j.violation || j.uncertain) return false;
    return maxKurus === null || p.priceKurus <= maxKurus;
  }).length;
}

function adequacyFor(
  row: Row,
  budget: { maxTl?: number | null; minTl?: number | null } = {},
): CatalogAdequacy {
  const q = queries.get(row.id);
  if (!q) throw new Error(row.id);
  return assessCatalogAdequacy({
    queryText: q.q,
    priceMinTl: budget.minTl ?? q.priceMinTl ?? null,
    priceMaxTl: budget.maxTl ?? q.priceMaxTl ?? null,
    outcome: {
      mode: "results",
      items: row.cards.map((c) => ({
        title: c.title,
        minPrice: catalog.get(c.productId)?.priceKurus ?? null,
        inStock: true,
        match: { tier: "exact" as const, relaxed: [] },
      })),
      trace: { truncated: false },
    },
    droppedForPrice: 0,
  });
}

function decide(adequacy: CatalogAdequacy, over: Partial<DiscoveryInput> = {}) {
  return decideExternalDiscovery(
    {
      source: "text",
      need: "product_search",
      explicitWebRequest: false,
      identity: null,
      adequacy,
      availability: AVAILABLE,
      guards: GUARDS,
      ...over,
    },
    policy,
  );
}

describe("C-1 yeniden değerlendirme (kayıtlı veri, güncel main; tüm kartlar exact varsayımı)", () => {
  const normal = evaluated.map((r) => ({
    row: r,
    id: r.id,
    truth: truthOf(truthCount(r, null)),
    adequacy: adequacyFor(r),
  }));

  it("51 sorgulu küme ve etiketli katalog hâlâ aynı", () => {
    expect(evaluated).toHaveLength(51);
  });

  it("normal koşu: sağlıklı sorgularda sahte 'yetersiz' yok (kredi israfı yok)", () => {
    const m: Record<string, number> = {};
    for (const r of normal) {
      const key = `${r.truth}>${r.adequacy.verdict}`;
      m[key] = (m[key] ?? 0) + 1;
    }
    console.info("[calibration] normal", JSON.stringify(m));
    expect(Object.values(m).reduce((a, b) => a + b, 0)).toBe(51);
    expect(
      normal.filter((r) => r.truth === "adequate" && r.adequacy.verdict === "inadequate"),
    ).toHaveLength(0);
  });

  it("genel (C-1) otomatik tetik: kayıtlı veride hiç ateşlenmez, gerçek yetersiz sorgular kaçar", () => {
    const fired = normal.filter((r) => r.adequacy.verdict === "inadequate");
    const trulyInadequate = normal.filter((r) => r.truth === "inadequate");
    console.info(
      "[calibration] genel tetik",
      JSON.stringify({
        fired: fired.map((r) => r.id),
        trulyInadequate: trulyInadequate.map((r) => [r.id, r.adequacy.verdict]),
      }),
    );
    // C-1'in DB'li ölçümüyle (duyarlılık 0/4) aynı sonuç: genel tetik güvenilir değil, politika kapalı kalır.
    expect(fired).toHaveLength(0);
    expect(trulyInadequate.length).toBeGreaterThanOrEqual(4);
    for (const r of trulyInadequate) expect(decide(r.adequacy).trigger).toBe("none");
  });

  it("optimist hatalar: gerçekte yetersiz/ince ama 'yeterli' denen sorgular (aksesuar/parça sızıntısı)", () => {
    const optimistic = normal
      .filter((r) => r.truth !== "adequate" && r.adequacy.verdict === "adequate")
      .map((r) => r.id)
      .sort();
    console.info("[calibration] optimist", JSON.stringify(optimistic));
    // C-1 bilinen boşluğu: matkap (tür kural setinde yok).
    expect(optimistic).toContain("drill");
  });

  it("bütçe %25 senaryosu: 'bütçeye uyan ürün yok' tetiği ateşlediğinde haklıdır", () => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let tn = 0;
    for (const row of evaluated) {
      const prices = row.cards
        .map((c) => catalog.get(c.productId)?.priceKurus)
        .filter((x): x is number => typeof x === "number")
        .sort((a, b) => a - b);
      if (prices.length < 4) continue;
      const budgetTl = Math.floor((prices[Math.floor(prices.length / 4)] as number) / 100);
      const truth = truthOf(truthCount(row, budgetTl * 100)) === "inadequate";
      const predicted =
        decide(adequacyFor(row, { maxTl: budgetTl })).trigger === "budget_impossible";
      if (predicted && truth) tp++;
      else if (predicted) fp++;
      else if (truth) fn++;
      else tn++;
    }
    console.info("[calibration] butce25", JSON.stringify({ tp, fp, fn, tn }));
    if (tp + fp > 0) expect(tp / (tp + fp)).toBeGreaterThanOrEqual(0.8);
  });

  it("bütçe tabanı senaryosu (hiçbir ürüne uymayan alt sınır): neredeyse her sorguda tetik ateşlenir", () => {
    const missed: string[] = [];
    for (const row of evaluated) {
      const d = decide(adequacyFor(row, { minTl: 100_000_000 }));
      if (d.trigger !== "budget_impossible") missed.push(`${row.id}:${d.reasons.join("+")}`);
    }
    console.info("[calibration] butce-tabani kacan", JSON.stringify(missed));
    // C-1 DB'li ölçümünde 23/31 (duyarlılık 0,74); kayıtlı veride kalan kaçak, doğrulanamayan (belirsiz) ürünlerin
    // bütçeye hiç girmediği sorgudur (karar C: belirsizken yetersizlik iddia edilmez).
    expect(missed.length).toBeLessThanOrEqual(1);
  });
});

describe("kapsam boşluğu: 51 sorgulu küme model/kimlik düzeyi sorgu içermiyor", () => {
  it("hiçbir benchmark sorgusunda model işareti yok (kimlik tetiği bu kümeyle ölçülemez)", () => {
    const withIdentity = evaluated.filter((r) => {
      const q = queries.get(r.id);
      return (
        q !== undefined &&
        deriveWantedIdentity({ origin: "text", query: q.q, brand: null }) !== null
      );
    });
    expect(withIdentity.map((r) => r.id)).toEqual([]);
  });

  it("kimlik senaryo kümesi bu boşluğu kapatır: her kimlik durumundan örnek içerir", () => {
    const kinds = new Set<string>(IDENTITY_SCENARIOS.map((s) => s.expect));
    for (const needed of [
      "exact",
      "similar_only",
      "variant_conflict_only",
      "accessory_only",
      "other_color",
      "none",
      "not_wanted",
    ]) {
      expect(kinds.has(needed), needed).toBe(true);
    }
  });

  it("kimlik kaçırma tetiği: benzer/aksesuar/varyant çelişkisi tetikler, bulunan kimlik tetiklemez", () => {
    let triggered = 0;
    let wrong = 0;
    let wanted = 0;
    for (const s of IDENTITY_SCENARIOS) {
      if (s.source === "link") continue;
      const w =
        s.source === "photo"
          ? deriveWantedIdentity({ origin: "photo", exactQuery: s.request, brand: s.brand ?? null })
          : deriveWantedIdentity({ origin: "text", query: s.request, brand: s.brand ?? null });
      if (w === null) continue;
      wanted++;
      const d = decideExternalDiscovery(
        {
          source: s.source,
          need: "product_search",
          explicitWebRequest: false,
          identity: assessIdentity(w, s.catalog),
          adequacy: null,
          availability: AVAILABLE,
          guards: GUARDS,
        },
        policy,
      );
      const shouldTrigger = s.expect !== "exact" && s.expect !== "other_color";
      if (d.trigger === "identity_miss") triggered++;
      if ((d.trigger === "identity_miss") !== shouldTrigger) wrong++;
    }
    expect(wanted).toBeGreaterThanOrEqual(20);
    expect(triggered).toBeGreaterThan(0);
    expect(wrong).toBe(0);
  });
});
