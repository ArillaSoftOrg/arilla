import type { TrendSummary } from "@arilla/core";
import { describe, expect, it } from "vitest";
import {
  buildTrendsPageModel,
  magazineLayout,
  THEME_CARD_LIMIT,
  trendEyebrowKey,
} from "./trend-page-model.ts";
import { isTrendSlug } from "./trend-slug.ts";
import {
  resolveLegacyTrendAnchor,
  TREND_TOPICS,
  trendThemes,
  trendTopic,
} from "./trend-taxonomy.ts";

function trend(id: number, overrides: Partial<TrendSummary> = {}): TrendSummary {
  return {
    id,
    slug: `t-${id}`,
    title: `Trend ${id}`,
    description: "Açıklama.",
    category: "moda",
    trendType: "evergreen",
    featured: false,
    activeNow: false,
    heroImageUrl: null,
    heroSource: "placeholder",
    heroCandidates: [],
    productCount: 12,
    startingPrice: null,
    thumbnails: [],
    ...overrides,
  };
}

describe("trend konu sistemi (karar 0316)", () => {
  it("hedef 9 konu onaylanan sirada; gecis doneminde eski kategoriler konuya eslenir", () => {
    expect(TREND_TOPICS).toEqual([
      "moda-aksesuar",
      "teknoloji",
      "ev-yasam",
      "guzellik-bakim",
      "spor-outdoor",
      "hobi-eglence",
      "anne-bebek-cocuk",
      "otomobil-aksesuar",
      "evcil-hayvan",
    ]);
    expect(trendTopic({ category: "moda" })).toBe("moda-aksesuar");
    expect(trendTopic({ category: "guzellik" })).toBe("guzellik-bakim");
    expect(trendTopic({ category: "ev-yasam" })).toBe("ev-yasam");
    // Öğrenci tema; genel kampanya zorunlu konu almaz.
    expect(trendTopic({ category: "ogrenci" })).toBeNull();
    expect(trendTopic({ category: "genel" })).toBeNull();
  });

  it("temalar: sezonluk = mevsimlik/kampanya, öğrenci = gecis doneminde category", () => {
    expect(trendThemes({ category: "moda", trendType: "evergreen" })).toEqual([]);
    expect(trendThemes({ category: "moda", trendType: "seasonal" })).toEqual(["sezonluk"]);
    expect(trendThemes({ category: "genel", trendType: "campaign" })).toEqual(["sezonluk"]);
    expect(trendThemes({ category: "ogrenci", trendType: "seasonal" })).toEqual([
      "sezonluk",
      "ogrenci",
    ]);
  });
});

describe("buildTrendsPageModel", () => {
  it("sekmeler: once Öne Çıkanlar, sonra icerigi olan konular hedef sirada; bos konu yok", () => {
    const model = buildTrendsPageModel([
      trend(1, { category: "guzellik" }),
      trend(2, { category: "ev-yasam", featured: true }),
      trend(3, { category: "moda" }),
    ]);
    expect(model.tabs.map((tab) => tab.key)).toEqual([
      "featured",
      "moda-aksesuar",
      "ev-yasam",
      "guzellik-bakim",
    ]);
    expect(model.tabs.map((tab) => tab.key)).not.toContain("teknoloji");
  });

  it("öne çıkan yoksa Öne Çıkanlar sekmesi cizilmez", () => {
    const model = buildTrendsPageModel([trend(1)]);
    expect(model.tabs.map((tab) => tab.key)).toEqual(["moda-aksesuar"]);
  });

  it("hicbir koleksiyon kaybolmaz: konusuz genel ve öğrenci koleksiyonlari Tüm koleksiyonlar'da", () => {
    const trends = [
      trend(1, { category: "genel", trendType: "campaign" }),
      trend(2, { category: "ogrenci" }),
      trend(3, { category: "moda" }),
    ];
    const model = buildTrendsPageModel(trends);
    expect(model.all.map((t) => t.id)).toEqual([1, 2, 3]);
    const inTabs = model.tabs.flatMap((tab) => tab.trends.map((t) => t.id));
    expect(inTabs).toEqual([3]);
    expect(model.themes.map((theme) => theme.key)).toEqual(["sezonluk", "ogrenci"]);
  });

  it("tema seridi sinirli; sezonda olan koleksiyon one gelir, sira korunur", () => {
    const seasonal = Array.from({ length: 6 }, (_, i) =>
      trend(i + 1, { category: "genel", trendType: "seasonal", activeNow: i === 4 }),
    );
    const theme = buildTrendsPageModel(seasonal).themes.find((t) => t.key === "sezonluk");
    expect(theme?.trends).toHaveLength(THEME_CARD_LIMIT);
    expect(theme?.trends.map((t) => t.id)).toEqual([5, 1, 2, 3]);
  });

  it("sekme icinde sort_order sirasi korunur; konu sekmesi o konunun tamamini tasir", () => {
    const many = Array.from({ length: 25 }, (_, i) => trend(i + 1));
    const tab = buildTrendsPageModel(many).tabs.find((t) => t.key === "moda-aksesuar");
    expect(tab?.trends.map((t) => t.id)).toEqual(many.map((t) => t.id));
  });

  it("tekrar azaltma: ilk sekmedeki koleksiyon temada tekrarlanmaz; her koleksiyon en cok bir temada", () => {
    const items = [
      trend(1, { featured: true, trendType: "seasonal" }),
      trend(2, { category: "ogrenci", trendType: "seasonal" }),
      trend(3, { category: "genel", trendType: "campaign" }),
      trend(4, { category: "ogrenci" }),
    ];
    const model = buildTrendsPageModel(items);
    const ids = (key: string) => model.themes.find((t) => t.key === key)?.trends.map((t) => t.id);
    expect(model.tabs[0]?.key).toBe("featured");
    expect(ids("sezonluk")).toEqual([3]);
    expect(ids("ogrenci")).toEqual([2, 4]);
    // Hicbiri kaybolmaz.
    expect(model.all.map((t) => t.id)).toEqual([1, 2, 3, 4]);
  });

  it("hic trend yoksa sekme ve tema yok", () => {
    const model = buildTrendsPageModel([]);
    expect(model.tabs).toEqual([]);
    expect(model.themes).toEqual([]);
    expect(model.all).toEqual([]);
  });

  it("kart ust satiri bulundugu sekmeyi tekrar yazmaz", () => {
    const t = trend(1, { category: "moda", trendType: "seasonal" });
    expect(trendEyebrowKey(t, "featured")).toEqual({ kind: "topic", key: "moda-aksesuar" });
    expect(trendEyebrowKey(t, "moda-aksesuar")).toEqual({ kind: "theme", key: "sezonluk" });
    expect(trendEyebrowKey(trend(2, { category: "genel" }), "all")).toBeNull();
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
      key: "guzellik-bakim",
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
