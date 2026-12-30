import {
  type PublicShowcase,
  type PublicTrendTaxonomy,
  SHOWCASE_CARD_LIMIT,
  type TrendSummary,
  type TrendTermClassification,
} from "@arilla/core";
import { describe, expect, it } from "vitest";
import { buildTrendsPageModel, magazineLayout, trendEyebrow } from "./trend-page-model.ts";
import { isTrendSlug } from "./trend-slug.ts";
import { resolveLegacyTrendAnchor } from "./trend-taxonomy.ts";

const term = (slug: string, label: string, sortOrder: number, dedupeRank = 100) => ({
  slug,
  label,
  sortOrder,
  dedupeRank,
  description: null,
});

/** Siralama bilerek slug sirasindan farkli: model sort_order'a uyar, adlara degil. */
const TAXONOMY: PublicTrendTaxonomy = {
  categories: [
    term("zeta-kategori", "Zeta", 10),
    term("alfa-kategori", "Alfa", 20),
    term("bos-kategori", "Boş", 30),
  ],
  themes: [term("tema-a", "Tema A", 10, 100), term("tema-b", "Tema B", 20, 10)],
};
const LABELS = {
  "zeta-kategori": "Zeta",
  "alfa-kategori": "Alfa",
  "tema-a": "Tema A",
  "tema-b": "Tema B",
};

function cls(overrides: Partial<TrendTermClassification> = {}): TrendTermClassification {
  return { primary: null, secondary: [], themes: [], ...overrides };
}

function trend(
  id: number,
  classification: Partial<TrendTermClassification> = {},
  o: Partial<TrendSummary> = {},
): TrendSummary {
  return {
    id,
    slug: `t-${id}`,
    title: `Trend ${id}`,
    description: "Açıklama.",
    category: "genel", // okuma yolu bunu OKUMAZ
    trendType: "evergreen",
    featured: false,
    activeNow: false,
    heroImageUrl: null,
    heroSource: "placeholder",
    heroCandidates: [],
    productCount: 12,
    startingPrice: null,
    thumbnails: [],
    classification: cls(classification),
    ...o,
  };
}

const showcase = (slug: string, trendIds: number[], pinned = 0): PublicShowcase => ({
  slug,
  label: slug,
  description: null,
  trendIds,
  pinned,
});

describe("buildTrendsPageModel (dinamik taksonomi, karar 0317)", () => {
  it("sekmeler: Öne Çıkanlar sonra gorunur kategoriler sort_order sirasinda; bos kategori yok", () => {
    const model = buildTrendsPageModel(
      [
        trend(1, { primary: "alfa-kategori" }),
        trend(2, { primary: "zeta-kategori" }, { featured: true }),
      ],
      TAXONOMY,
      [],
    );
    expect(model.tabs.map((tab) => tab.key)).toEqual([
      "featured",
      "zeta-kategori",
      "alfa-kategori",
    ]);
    expect(model.tabs.map((tab) => tab.label)).toEqual([null, "Zeta", "Alfa"]);
  });

  it("ana ve ikincil uyelik: ikincil kategori sekmesinde de gorunur; ana uyeler once", () => {
    const model = buildTrendsPageModel(
      [
        trend(1, { primary: "alfa-kategori", secondary: ["zeta-kategori"] }),
        trend(2, { primary: "zeta-kategori" }),
        trend(3, { primary: "alfa-kategori", secondary: ["zeta-kategori"] }),
        trend(4, { secondary: ["zeta-kategori"] }),
      ],
      TAXONOMY,
      [],
    );
    const zeta = model.tabs.find((tab) => tab.key === "zeta-kategori");
    expect(zeta?.trends.map((t) => t.id)).toEqual([2, 1, 3, 4]); // ana: 2; ikincil: 1, 3, 4
    expect(model.tabs.find((tab) => tab.key === "alfa-kategori")?.trends.map((t) => t.id)).toEqual([
      1, 3,
    ]);
  });

  it("konusuz koleksiyon: eski category'ye dusmez, sekmede yok, Tüm koleksiyonlar'da var", () => {
    const orphan = trend(1, {}, { category: "moda" });
    const model = buildTrendsPageModel(
      [orphan, trend(2, { primary: "alfa-kategori" })],
      TAXONOMY,
      [],
    );
    expect(model.tabs.flatMap((tab) => tab.trends.map((t) => t.id))).toEqual([2]);
    expect(model.themes).toEqual([]);
    expect(model.all.map((t) => t.id)).toEqual([1, 2]);
  });

  it("gizli (taksonomide olmayan) kategoriler cizilmez", () => {
    const model = buildTrendsPageModel(
      [trend(1, { primary: "gizli-kategori", themes: ["gizli-tema"] })],
      TAXONOMY,
      [],
    );
    expect(model.tabs).toEqual([]);
    expect(model.themes).toEqual([]);
    expect(model.all).toHaveLength(1);
  });

  it("vitrinler yonetim sirasiyla; ayni koleksiyon birden cok vitrinde yer alir", () => {
    const model = buildTrendsPageModel([trend(1), trend(2)], TAXONOMY, [
      showcase("b", [1], 1),
      showcase("a", [1, 2], 2),
    ]);
    expect(model.themes.map((t) => t.key)).toEqual(["b", "a"]);
    expect(model.themes.map((t) => t.trends.map((x) => x.id))).toEqual([[1], [1, 2]]);
  });

  it("vitrin en cok SHOWCASE_CARD_LIMIT kart; bilinmeyen kimlik ve bos vitrin cizilmez", () => {
    const items = Array.from({ length: 6 }, (_, i) => trend(i + 1));
    const model = buildTrendsPageModel(items, TAXONOMY, [
      showcase("a", [6, 5, 4, 3, 2, 1], 6),
      showcase("yok", [99]),
    ]);
    expect(model.themes.map((t) => t.key)).toEqual(["a"]);
    expect(model.themes[0]?.trends).toHaveLength(SHOWCASE_CARD_LIMIT);
    expect(model.themes[0]?.trends.map((t) => t.id)).toEqual([6, 5, 4, 3]);
  });

  it("kart etiketleri: yayinda olmayan temanin adi disari sizmaz", () => {
    const items = [trend(1, { themes: ["tema-a", "tema-b"] })];
    const model = buildTrendsPageModel(items, TAXONOMY, [showcase("tema-b", [1])]);
    expect(model.labels["tema-a"]).toBeUndefined();
    expect(model.labels["tema-b"]).toBe("tema-b");
  });

  it("sira verilmemis vitrinde gorulenler arkaya alinir, cikarilmaz; sira verilmisse aynen", () => {
    const items = [trend(1, {}, { featured: true }), trend(2), trend(3)];
    const auto = buildTrendsPageModel(items, TAXONOMY, [
      showcase("a", [1, 2]),
      showcase("b", [1, 2, 3]),
    ]);
    expect(auto.themes.map((t) => t.trends.map((x) => x.id))).toEqual([
      [2, 1],
      [3, 1, 2],
    ]);
    const curated = buildTrendsPageModel(items, TAXONOMY, [showcase("a", [1, 2], 2)]);
    expect(curated.themes[0]?.trends.map((t) => t.id)).toEqual([1, 2]);
  });

  it("sabitlenen uye yerinde kalir; sirasizlardan gorulen arkaya alinir", () => {
    const items = [trend(1, {}, { featured: true }), trend(2, {}, { featured: true }), trend(3)];
    const model = buildTrendsPageModel(items, TAXONOMY, [showcase("a", [1, 2, 3], 1)]);
    expect(model.themes[0]?.trends.map((t) => t.id)).toEqual([1, 3, 2]);
  });

  it("Öne Çıkanlar bagimsiz: kategoriye bagli degil", () => {
    const model = buildTrendsPageModel([trend(1, {}, { featured: true })], TAXONOMY, []);
    expect(model.tabs.map((t) => t.key)).toEqual(["featured"]);
  });

  it("hic trend yoksa sekme ve tema yok", () => {
    const model = buildTrendsPageModel([], TAXONOMY, []);
    expect([model.tabs, model.themes, model.all]).toEqual([[], [], []]);
  });

  it("kart ust satiri: ana kategori (baglam degilse), yoksa baglam disi ilk tema", () => {
    const t = trend(1, { primary: "zeta-kategori", themes: ["tema-a"] });
    expect(trendEyebrow(t, "featured", LABELS)).toBe("Zeta");
    expect(trendEyebrow(t, "zeta-kategori", LABELS)).toBe("Tema A");
    expect(trendEyebrow(t, "tema-a", LABELS)).toBe("Zeta");
    expect(trendEyebrow(trend(2), "all", LABELS)).toBeNull();
  });
});

describe("isTrendSlug", () => {
  it.each(["kuru-ciltlere-son", "5-dakikada-hazir", "11-11de-alinacaklar"])(
    "%s gecerli",
    (slug) => {
      expect(isTrendSlug(slug)).toBe(true);
    },
  );

  it.each(["", "Kuru-Ciltlere", "a b", "a--b", "-a", "a-", "../etc", "a/b", `${"a".repeat(81)}`])(
    "%j gecersiz",
    (slug) => {
      expect(isTrendSlug(slug)).toBe(false);
    },
  );
});

describe("eski bolum capalari (karar 0316 geriye uyum)", () => {
  it("eski konu capalari yeni sekmeye, eski bolumler temaya yonlenir", () => {
    expect(resolveLegacyTrendAnchor("#trend-moda")).toEqual({ kind: "tab", key: "moda-aksesuar" });
    expect(resolveLegacyTrendAnchor("trend-guzellik")).toEqual({
      kind: "tab",
      key: "guzellik-kisisel-bakim",
    });
    expect(resolveLegacyTrendAnchor("#trend-guzellik-bakim")).toEqual({
      kind: "tab",
      key: "guzellik-kisisel-bakim",
    });
    for (const old of ["#trend-now", "#trend-seasonal"]) {
      expect(resolveLegacyTrendAnchor(old)).toEqual({ kind: "section", id: "trend-tema-sezonluk" });
    }
    expect(resolveLegacyTrendAnchor("#trend-ogrenci")).toEqual({
      kind: "section",
      id: "trend-tema-ogrenci",
    });
  });

  it("degismeyen ya da bilinmeyen capa icin yonlendirme yok", () => {
    for (const same of ["#trend-featured", "#trend-ev-yasam", "#trend-all", "#baska", ""]) {
      expect(resolveLegacyTrendAnchor(same)).toBeNull();
    }
  });
});

describe("magazineLayout (karar 0316: son satirda tek kart kalmaz)", () => {
  const rows = (n: number) => {
    const out: number[] = [];
    for (const cell of magazineLayout(n)) {
      if (cell.rowStart) out.push(0);
      out[out.length - 1] = (out.at(-1) ?? 0) + 1;
    }
    return out;
  };

  it("n >= 2 icin her satir iki ya da uc kart; kart sayisi korunur", () => {
    for (let n = 2; n <= 30; n += 1) {
      const plan = rows(n);
      expect(plan.reduce((a, b) => a + b, 0)).toBe(n);
      expect(plan.every((size) => size === 2 || size === 3)).toBe(true);
    }
  });

  it("dagilim ornekleri ve ikili satirda asimetri yonu sirayla degisir", () => {
    expect(rows(2)).toEqual([2]);
    expect(rows(3)).toEqual([3]);
    expect(rows(4)).toEqual([2, 2]);
    expect(rows(5)).toEqual([2, 3]);
    expect(rows(6)).toEqual([2, 2, 2]);
    expect(rows(8)).toEqual([2, 3, 3]);
    expect(magazineLayout(4).map((c) => c.slot)).toEqual([
      "pair-wide",
      "pair-narrow",
      "pair-narrow",
      "pair-wide",
    ]);
  });
});
