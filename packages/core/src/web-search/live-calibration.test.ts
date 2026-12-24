/**
 * Katalog yeterliliği ve başlık uygunluğu eşiklerinin BENCHMARK VERİSİNDEN doğrulanması (docs/decisions/0322,
 * Faz C-1). Veri: dondurulmuş kapı baseline'ı (`gate-baseline.json`: gerçek `searchByIntent` çıktısı + hakem
 * etiketi, 51 sorgu, 306 ürünlük katalog) ve etiketli katalog (`labeled-catalog.json`: ürün başına tür/kind,
 * `ai_preliminary` = insan onaylı DEĞİL). DB, ağ ve model YOK: dosyalar okunur.
 *
 * Bu test bir DOĞRULAMA KAPISIDIR: baseline yenilenir ya da kurallar değişirse sayılar kayar ve eşik YENİDEN
 * türetilmelidir (tabanı geçirmek için güncellemek yasaktır; karar 0304).
 *
 * SINIRLAR (dürüstçe): baseline kart başına `match.tier`, `relaxed`, sonuç kipi ve `truncated` taşımaz; bu
 * sinyallerin eşikleri yalnızca DB'li canlı ölçümle (`bench:search`) kalibre edilebilir ve burada KALİBRE
 * EDİLMEMİŞTİR. Aşağıdaki ölçümler başlık düzeyinde (kural motoru + parça/aksesuar + tema + bütçe) ALT SINIRDIR:
 * tüm kartlar `exact` varsayılır.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LABEL_QUERIES } from "../search/eval/benchmark/label-queries.ts";
import { ADEQUATE_MIN_QUALIFYING, assessCatalogAdequacy } from "./live-adequacy.ts";
import { assessTitleFit } from "./live-title-fit.ts";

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
interface LabeledProduct {
  id: number;
  title: string;
  priceKurus: number;
  type: string;
  kind: string;
}

const baseline = fixture("gate-baseline.json") as { rows: Row[] };
const catalog = new Map<number, LabeledProduct>(
  (fixture("labeled-catalog.json") as { products: LabeledProduct[] }).products.map((p) => [
    p.id,
    p,
  ]),
);
const queries = new Map(LABEL_QUERIES.map((q) => [q.id, q]));
const rows = baseline.rows.filter((r) => queries.has(r.id));
const judgedPrimary = (r: Row): number => r.cards.filter((c) => c.tier === "primary").length;

function adequacyOf(r: Row) {
  const q = queries.get(r.id);
  if (!q) throw new Error(`sorgu yok: ${r.id}`);
  return assessCatalogAdequacy({
    queryText: q.q,
    priceMinTl: q.priceMinTl ?? null,
    priceMaxTl: q.priceMaxTl ?? null,
    outcome: {
      mode: "results",
      items: r.cards.map((c) => ({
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

describe("eşik türetimi: ADEQUATE_MIN_QUALIFYING baseline verisindeki boşluğa oturur", () => {
  const counts = rows.map(judgedPrimary);

  it("baseline 51 sorgu içerir ve kataloğun tüm kartları etiketlidir", () => {
    expect(rows).toHaveLength(51);
    for (const r of rows)
      for (const c of r.cards) expect(catalog.has(c.productId), c.title).toBe(true);
  });

  it("hakemin 'primary' saydığı kart sayısı eşik değerinden önce ve sonra ayrışır (boşluk)", () => {
    // 0-2: dar/yok sorgular; 4+: sağlıklı. 3 değerini hiçbir sorgu almaz.
    expect(counts.filter((n) => n === 3)).toHaveLength(0);
    expect(counts.filter((n) => n < ADEQUATE_MIN_QUALIFYING).every((n) => n <= 2)).toBe(true);
    expect(counts.filter((n) => n >= ADEQUATE_MIN_QUALIFYING).every((n) => n >= 4)).toBe(true);
    expect(counts.filter((n) => n <= 2)).toHaveLength(12);
    expect(counts.filter((n) => n >= 4)).toHaveLength(39);
  });

  it("katalogda OLMAYAN ürünlerde (absent sınıfı) hakem hiç 'primary' görmez, ham sayı 4-7 karttır", () => {
    const absent = rows.filter((r) => r.class === "absent");
    expect(absent.map((r) => r.id).sort()).toEqual(["drill", "scooter", "stroller"]);
    for (const r of absent) {
      expect(judgedPrimary(r), r.id).toBe(0);
      expect(r.cards.length, r.id).toBeGreaterThanOrEqual(4);
    }
  });
});

describe("başlık uygunluğu: etiketli gerçek ürünlerle ölçüm", () => {
  it("ana ürün sorgularında isMain: kesinlik ≥ 0,80, duyarlılık ≥ 0,92 (ölçülen 0,82 / 0,94)", () => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const r of rows) {
      const q = queries.get(r.id);
      if (q?.expect.role !== "main") continue;
      for (const c of r.cards) {
        const p = catalog.get(c.productId);
        if (!p) continue;
        const truth = p.kind === "main" && q.expect.types.includes(p.type);
        const pred = assessTitleFit(q.q, c.title).isMain;
        if (pred && truth) tp++;
        else if (pred) fp++;
        else if (truth) fn++;
      }
    }
    expect(tp / (tp + fp)).toBeGreaterThanOrEqual(0.8);
    expect(tp / (tp + fn)).toBeGreaterThanOrEqual(0.92);
  });

  it("aksesuar sorgularında istenen sınıf: duyarlılık ≥ 0,99, kesinlik ≥ 0,64 (ölçülen 1,00 / 0,66)", () => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const r of rows) {
      const q = queries.get(r.id);
      if (q?.expect.role !== "accessory") continue;
      for (const c of r.cards) {
        const p = catalog.get(c.productId);
        if (!p) continue;
        const truth =
          (p.kind === "accessory" || p.kind === "part") && q.expect.types.includes(p.type);
        const pred = assessTitleFit(q.q, c.title).isMain;
        if (pred && truth) tp++;
        else if (pred) fp++;
        else if (truth) fn++;
      }
    }
    expect(tp / (tp + fn)).toBeGreaterThanOrEqual(0.99);
    expect(tp / (tp + fp)).toBeGreaterThanOrEqual(0.64);
  });

  it("etiketli aksesuar/parça kartlarının sızıntısı ana ürün sorgularında ≤ %58 (ölçülen %54): kural setinin tanımadığı türler sızar", () => {
    let total = 0;
    let leaked = 0;
    const leakedQueries = new Set<string>();
    for (const r of rows) {
      const q = queries.get(r.id);
      if (q?.expect.role !== "main") continue;
      for (const c of r.cards) {
        const p = catalog.get(c.productId);
        if (!p || !(p.kind === "accessory" || p.kind === "part")) continue;
        total++;
        if (assessTitleFit(q.q, c.title).isMain) {
          leaked++;
          leakedQueries.add(q.q);
        }
      }
    }
    expect(total).toBe(67);
    expect(leaked / total).toBeLessThanOrEqual(0.58);
    // Sızıntı yalnız kural setinin başlık türünü tanımadığı sorgularda yoğunlaşır (tv, çanta, airfryer, matkap,
    // scooter, bebek arabası); bilinen türlerde (kulaklık, klavye, iphone, laptop, mouse) aksesuar sızmaz.
    for (const known of ["kulaklık", "klavye"]) expect(leakedQueries.has(known)).toBe(false);
  });
});

describe("katalog yeterliliği: kayıtlı gerçek sonuçlarla (tüm kartlar exact varsayımıyla, alt sınır)", () => {
  const verdicts = new Map(rows.map((r) => [r.id, adequacyOf(r)]));

  it("SAHTE TETİKLEME YOK: sağlıklı sorguların (hakem primary ≥ 4) 39'unun 39'u yeterli: kredi israfı yok", () => {
    const healthy = rows.filter((r) => judgedPrimary(r) >= 4);
    expect(healthy).toHaveLength(39);
    for (const r of healthy) expect(verdicts.get(r.id)?.verdict, r.id).toBe("adequate");
  });

  it("dar/yok sorguların (hakem primary ≤ 2) en az yarısı yeterli DEĞİL (ölçülen 7/12); otomatik yönlenen yok", () => {
    const narrow = rows.filter((r) => judgedPrimary(r) <= 2);
    expect(narrow).toHaveLength(12);
    const flagged = narrow.filter((r) => verdicts.get(r.id)?.verdict !== "adequate");
    expect(flagged.length).toBeGreaterThanOrEqual(7);
    // Düzeltme B (asıl ad): "TV ... Askı Aparatı Hediyeli" artık gerçek TV sayılır; tv-55'te 1 gerçek TV korunur.
    // Yetersizlik kanıtlanamadığı için 'thin' (otomatik canlı çağrı yok). Kayıtlı veri tüm kartları exact varsayar.
    expect(verdicts.get("tv-55")?.verdict).toBe("thin");
    expect(narrow.filter((r) => verdicts.get(r.id)?.verdict === "inadequate")).toHaveLength(0);
  });

  it("BİLİNEN BOŞLUK: matkap kural setinde tanınmadığı için 'uygun' görünür; bebek arabası artık BELİRSİZ (düzeltme C)", () => {
    const missed = rows
      .filter((r) => r.class === "absent")
      .filter((r) => verdicts.get(r.id)?.verdict === "adequate")
      .map((r) => r.id);
    expect(missed).toEqual(["drill"]);
    expect(verdicts.get("stroller")).toMatchObject({ verdict: "thin" });
    expect(verdicts.get("stroller")?.reasons).toContain("unverified_only");
    expect(verdicts.get("scooter")?.verdict).not.toBe("adequate");
  });

  it("hiçbir sağlıklı sorgu 'yetersiz' çıkmaz (otomatik canlı çağrı tetiklenmez)", () => {
    for (const r of rows.filter((x) => judgedPrimary(x) >= 4)) {
      expect(verdicts.get(r.id)?.verdict, r.id).not.toBe("inadequate");
    }
  });
});
