import {
  LEGACY_TAXONOMY,
  legacyClassification,
  legacyShowcases,
  type TrendSummary,
} from "@arilla/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { COLLAGE_MIN_IMAGES, trendCoverKind } from "./editorial-cards.tsx";
import { TREND_COPY } from "./trend-copy.ts";
import { TrendlerView } from "./trendler-view.tsx";

function thumbs(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    productId: 100 + i,
    title: `Ürün ${i + 1}`,
    brandName: "Marka",
    imageUrl: `https://img.example/p${i + 1}.jpg`,
  }));
}

function trend(id: number, overrides: Partial<TrendSummary> = {}): TrendSummary {
  const thumbnails = thumbs(5);
  return {
    id,
    slug: `koleksiyon-${id}`,
    title: `Koleksiyon ${id}`,
    description: `Koleksiyon ${id} açıklaması.`,
    category: "moda",
    trendType: "evergreen",
    featured: false,
    activeNow: false,
    heroImageUrl: thumbnails[0]?.imageUrl ?? null,
    heroSource: "product",
    heroCandidates: thumbnails.map((t) => t.imageUrl),
    productCount: 12,
    startingPrice: 129_900,
    thumbnails,
    ...overrides,
  };
}

const TRENDS = [
  trend(1, { featured: true, category: "ev-yasam" }),
  trend(2, { category: "moda" }),
  trend(3, { category: "guzellik", trendType: "seasonal", activeNow: true }),
  trend(4, { category: "ogrenci" }),
  trend(5, { category: "genel", trendType: "campaign" }),
  trend(6, {
    category: "moda",
    heroSource: "trend",
    heroImageUrl: "https://media.example/kapak.webp",
    heroCandidates: ["https://media.example/kapak.webp"],
  }),
];

function render(trends: readonly TrendSummary[] = TRENDS): string {
  // Gecis oncesi (bayrak kapali) yol: eski sutunlardan turetilmis uyelik + eski taksonomi.
  const withClass = trends.map((item) => ({ ...item, classification: legacyClassification(item) }));
  return renderToStaticMarkup(
    createElement(TrendlerView, {
      trends: withClass,
      taxonomy: LEGACY_TAXONOMY,
      showcases: legacyShowcases(trends),
    }),
  );
}

describe("/trendler editoryal görünüm (karar 0316)", () => {
  it("konu sekmeleri: WAI-ARIA sekme deseni, ilk sekme seçili, diğer paneller gizli", () => {
    const html = render();
    expect(html).toContain(`role="tablist" aria-label="${TREND_COPY.navLabel}"`);
    const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map((m) => m[0]);
    expect(tabs.length).toBe(4); // Öne Çıkanlar, Moda & Aksesuar, Ev & Yaşam, Güzellik & Bakım
    expect(tabs[0]).toContain('aria-selected="true"');
    expect(tabs[0]).toContain('tabindex="0"');
    for (const tab of tabs.slice(1)) {
      expect(tab).toContain('aria-selected="false"');
      expect(tab).toContain('tabindex="-1"');
    }
    const panels = [...html.matchAll(/<div[^>]*role="tabpanel"[^>]*>/g)].map((m) => m[0]);
    expect(panels).toHaveLength(4);
    expect(panels[0]).not.toContain("hidden");
    for (const panel of panels.slice(1)) expect(panel).toContain("hidden");
  });

  it("içeriği olmayan konu sekmesi çizilmez", () => {
    const html = render();
    for (const empty of ["Teknoloji", "Spor & Outdoor", "Evcil Hayvan"]) {
      expect(html).not.toContain(`>${empty}<`);
    }
  });

  it("hiçbir koleksiyon kaybolmaz: her koleksiyonun bağlantısı sunucu çıktısında (genel dahil)", () => {
    const html = render();
    for (const t of TRENDS) expect(html).toContain(`href="/trendler/${t.slug}"`);
    expect(html).toContain('id="trend-all"');
    expect(html).toContain(`${TREND_COPY.all} <span`);
  });

  it("tüm koleksiyonlara belirgin erişim: sekme satırında sayılı bağlantı, açıklama metni güncel", () => {
    const html = render();
    expect(html).toMatch(
      new RegExp(`href="#trend-all"[^>]*>${TREND_COPY.allLink}<span[^>]*>${TRENDS.length}</span>`),
    );
    expect(html).toContain(TREND_COPY.allShow);
    expect(html).toContain("Stil, yaşam ve alışveriş ilhamı.");
  });

  it("iki koleksiyonlu sekme: büyük kart + yalnız kart yerine dengeli ikili satır", () => {
    const pair = [
      { ...TRENDS[0], id: 901, slug: "cift-1", featured: false, category: "ev-yasam" as const },
      { ...TRENDS[0], id: 902, slug: "cift-2", featured: false, category: "ev-yasam" as const },
    ];
    const html = render(pair as typeof TRENDS);
    expect(html).toContain('data-slot="pair-wide"');
    expect(html).toContain('data-slot="pair-narrow"');
    for (const t of pair) expect(html).toContain(`href="/trendler/${t.slug}"`);
  });

  it("koleksiyon kartlarında fiyat yok", () => {
    const html = render();
    expect(html).not.toMatch(/başlayan|₺|\bTL\b/);
  });

  it("tema şeritleri: Sezonluk ve Öğrenci ana sekme değil, ayrı bölüm", () => {
    const html = render();
    expect(html).toContain(`id="trend-tema-sezonluk"`);
    expect(html).toContain(`id="trend-tema-ogrenci"`);
    expect(html).not.toMatch(/role="tab"[^>]*>Öğrenci</);
  });

  it("vitrin yerleşimi kart sayısına göre: tek kart geniş editoryal, iki kart düz kart", () => {
    const section = (html: string, key: string) =>
      html.slice(html.indexOf(`id="trend-tema-${key}"`)).split("</section>")[0] ?? "";
    const html = render();
    const solo = section(html, "ogrenci");
    expect(html).toMatch(/id="trend-tema-ogrenci"[^>]*data-count="1"/);
    expect(solo).toContain('href="/trendler/koleksiyon-4"');
    // Tek kartlı vitrin bağlantı yazısını korur (karar 0358, tipografi).
    expect(solo).toContain(TREND_COPY.exploreCollection);
    // Başlık hiyerarşisi bozulmaz: bölüm başlığı h2, kart başlığı h3.
    expect(solo).toMatch(/<h2[^>]*>Öğrencilere Özel/);
    expect(solo).toMatch(/<h3[^>]*><a href="\/trendler\/koleksiyon-4"/);
    const many = section(html, "sezonluk");
    expect(html).toMatch(/id="trend-tema-sezonluk"[^>]*data-count="2"/);
    expect(many.match(/<article/g)).toHaveLength(2);
  });

  it("vitrin yoksa bölüm çizilmez; koleksiyonlar Tüm koleksiyonlar'da kalır", () => {
    const html = renderToStaticMarkup(
      createElement(TrendlerView, {
        trends: TRENDS.map((item) => ({ ...item, classification: legacyClassification(item) })),
        taxonomy: LEGACY_TAXONOMY,
        showcases: [],
      }),
    );
    expect(html).not.toContain('id="trend-tema-');
    expect(html).toContain('id="trend-all"');
  });

  it("tek h1; kapaklar dekoratif (alt boş), başlık bağlantısı adı taşır", () => {
    const html = render();
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).not.toMatch(/<img(?![^>]*alt="")[^>]*>/);
  });

  it("boş liste: mevcut boş durum korunur", () => {
    const html = render([]);
    expect(html).toContain(TREND_COPY.emptyTitle);
    expect(html).not.toContain('role="tablist"');
  });
});

describe("kapak seçimi", () => {
  it("özel kapak > ürün kolajı > tek ürün görseli > yer tutucu", () => {
    expect(trendCoverKind(trend(1, { heroSource: "trend" }))).toBe("cover");
    expect(trendCoverKind(trend(2))).toBe("collage");
    const few = thumbs(COLLAGE_MIN_IMAGES - 1);
    expect(
      trendCoverKind(trend(3, { thumbnails: few, heroCandidates: few.map((t) => t.imageUrl) })),
    ).toBe("product");
    expect(
      trendCoverKind(
        trend(4, {
          thumbnails: [],
          heroCandidates: [],
          heroSource: "placeholder",
          heroImageUrl: null,
        }),
      ),
    ).toBe("placeholder");
  });

  it("kolaj en fazla 4 ürün gösterir", () => {
    const html = render([trend(1, { featured: true })]);
    const collage = html.slice(html.indexOf('data-tiles="'), html.indexOf('data-tiles="') + 20);
    expect(collage).toContain('data-tiles="4"');
  });
});

describe("tema açıklaması", () => {
  const renderWith = (description: string | null) =>
    renderToStaticMarkup(
      createElement(TrendlerView, {
        trends: TRENDS.map((item) => ({ ...item, classification: legacyClassification(item) })),
        taxonomy: LEGACY_TAXONOMY,
        showcases: legacyShowcases(TRENDS).map((v) => ({ ...v, description })),
      }),
    );

  it("açıklama DB verisinden gelir (kodda sabit metin yok)", () => {
    const html = renderWith("Veritabanından gelen metin.");
    expect(html).toContain("Veritabanından gelen metin.");
    expect(html).not.toContain("Mevsime ve döneme göre");
  });

  it("açıklama yoksa boş paragraf ya da yer tutucu çizilmez; başlık kalır", () => {
    const html = renderWith(null);
    expect(html).toContain('id="trend-tema-sezonluk"');
    const section = html.slice(
      html.indexOf('id="trend-tema-sezonluk"'),
      html.indexOf('id="trend-tema-ogrenci"'),
    );
    // başlığın hemen ardından başlık bloğu kapanır: alt metin paragrafı yok
    expect(section).toContain("Sezonluk</h2></div>");
  });
});

describe("LCP kapak onceligi", () => {
  const imgs = (html: string) => html.match(/<img[^>]+>/g) ?? [];
  const eager = (html: string) => imgs(html).filter((tag) => tag.includes('loading="eager"'));
  const firstPanel = (featured: number) => {
    const items = Array.from({ length: featured }, (_, i) =>
      trend(i + 1, {
        featured: true,
        category: "genel",
        heroSource: "trend",
        heroImageUrl: `https://media.example/kapak-${i}.webp`,
        heroCandidates: [`https://media.example/kapak-${i}.webp`],
        thumbnails: [],
      }),
    );
    return render(items);
  };

  it("iki koleksiyonlu ilk sekmede iki kapak eager, yalniz ilki yuksek oncelikli", () => {
    const html = firstPanel(2);
    expect(eager(html)).toHaveLength(2);
    expect(eager(html).filter((tag) => tag.includes('fetchPriority="high"'))).toHaveLength(1);
    expect(eager(html)[0]).toContain('fetchPriority="high"');
  });

  it("buyuk kartli ilk sekmede yalniz buyuk kapak eager ve yuksek oncelikli", () => {
    const html = firstPanel(3);
    expect(eager(html)).toHaveLength(1);
    expect(eager(html)[0]).toContain('fetchPriority="high"');
  });
});

describe("iki koleksiyonlu duzende kapak adayi (karar 0388)", () => {
  const cover = (id: number) =>
    trend(id, {
      featured: true,
      category: "genel",
      heroSource: "trend",
      heroImageUrl: "https://media.example/k.webp",
      heroCandidates: ["https://media.example/k.webp"],
      heroSrcSet:
        "https://media.example/k-480.webp 480w, https://media.example/k-960.webp 960w, https://media.example/k.webp 1536w",
      thumbnails: [],
    });
  const covers = (count: number) =>
    (
      render(Array.from({ length: count }, (_, i) => cover(i + 1))).match(/<img[^>]+>/g) ?? []
    ).filter((tag) => tag.includes('loading="eager"'));

  it("ikili duzen: kirpmaya gore sizes, 960w ustu aday yok", () => {
    for (const tag of covers(2)) {
      expect(tag).toContain("773px");
      expect(tag).toContain("960w");
      expect(tag).not.toContain("1536w");
    }
  });

  it("buyuk kartli duzen degismez: tam boyut aday kalir", () => {
    expect(covers(3)[0]).toContain("1536w");
  });
});
