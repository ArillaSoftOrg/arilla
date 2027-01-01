import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { PriceDropCard, ProductCard } from "@arilla/ui";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { cardTitles } from "./lib/card-titles.ts";

const base = { href: "/urun/x", title: "Acme Pantolon", imageUrl: null, minPrice: 1000 };
const card = (props: Record<string, unknown>) =>
  renderToStaticMarkup(createElement(ProductCard, { ...base, ...props }));

describe("ortak ürün kartı (karar 0399)", () => {
  it("sırası: marka, ad, fiyat, mağaza", () => {
    const html = card({
      brand: "Acme",
      offerCount: 3,
      offerCountLabel: (n: number) => `${n} mağaza`,
    });
    const at = ["Acme<", "data-card-title", "data-card-price", "3 mağaza"].map((s) =>
      html.indexOf(s),
    );
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[0]).toBeGreaterThan(-1);
  });

  it("veride olmayan ya da yer tutucu marka satır üretmez", () => {
    for (const brand of [null, "", "Diğer", "Markasız", "Genel Markalar"]) {
      const html = card({ brand });
      expect(html).not.toContain("brandRow");
      if (brand) expect(html).not.toContain(brand);
    }
  });

  it("menü bağlantının dışında durur; verilmezse düğme çizilmez", () => {
    const menu = createElement("button", { type: "button" }, "⋯");
    const html = card({ menu });
    expect(html.indexOf("<button")).toBeGreaterThan(html.indexOf("</a>"));
    expect(card({})).not.toContain("<button");
  });

  it("markalı kartın kısa başlığı markayı başa eklemez", () => {
    const titles = cardTitles([{ productId: 1, title: "yüksek bel jean pantolon" }]);
    expect(titles.get(1)).toBe("yüksek bel jean pantolon");
  });

  it("fiyat düşüşü kartı sıra numarası göstermez, markasız veride mağazayı tekrar etmez", () => {
    const html = renderToStaticMarkup(
      createElement(PriceDropCard, {
        href: "/urun/x",
        title: "Pantolon",
        brand: null,
        store: "Trendyol",
        imageUrl: null,
        currency: "TRY",
        currentPrice: 1000,
        referencePrice: 2000,
        savings: 1000,
        dropPercent: 50,
        spark: [],
        savingsLabel: (amount: string) => `${amount} tasarruf`,
      }),
    );
    expect(html.match(/Trendyol/g)).toHaveLength(1);
    expect(html).not.toContain("001");
    expect(html).toContain("%50");
  });

  it("varsayılan görünüm ortak karttır", () => {
    expect(card({})).toContain('data-product-card="quiet"');
    expect(card({ quiet: false })).toContain('data-product-card="legacy"');
  });

  it("markasız menülü kart boş satır açmaz; menü adıyla erişilebilir kalır", () => {
    const menu = createElement("button", { type: "button", "aria-label": "Ürün işlemleri" }, "⋯");
    const html = card({ menu, brand: "Diğer" });
    expect(html).not.toContain("brandRow");
    expect(html).toContain("data-brandless");
    expect(html).toContain('data-card-title="" data-menu=""');
    expect(html).toContain('aria-label="Ürün işlemleri"');
    expect(card({ menu, brand: "Acme" })).not.toContain("data-brandless");
  });
});

/**
 * Eski düzene çıkış (`quiet={false}`) yalnız henüz taşınmamış yüzeylerde durur. Yüzey taşındıkça
 * listeden silinir; liste boşalınca eski düzen kaldırılır. Listeye ekleme yapılmaz.
 */
const LEGACY_CALLERS = [
  "apps/web/app/firsatlar/page.tsx",
  "apps/web/app/lib/search/web-grid-item.tsx",
  "apps/web/app/lib/search/web-search-view.tsx",
  "apps/web/app/nasil-calisir/demo-client.tsx",
  "apps/web/app/sohbet/chat-product-cards.tsx",
  "apps/web/app/urun/[slug]/page.tsx",
  "packages/ui/src/SearchComposer.tsx",
];

const root = fileURLToPath(new URL("../../../", import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /(?<!\.test)\.tsx$/.test(entry.name) ? [path] : [];
  });
}

describe("eski kart düzeni kullanımı", () => {
  it("yalnız listelenen dosyalarda kalır", () => {
    const found = ["apps/web/app", "packages/ui/src"]
      .flatMap((dir) => sources(join(root, dir)))
      .filter((path) => readFileSync(path, "utf8").includes("quiet={false}"))
      .map((path) => relative(root, path))
      .sort();
    expect(found).toEqual(LEGACY_CALLERS);
  });
});
