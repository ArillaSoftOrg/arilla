/**
 * PR 10a erişilebilirlik kuralları (CI'da koşar): giriş sayfalarının `main` + "İçeriğe geç"
 * yapısı, başlık sırası ve form sonucunda odağın gideceği öğe. Tarayıcı davranışı:
 * `e2e/a11y.e2e.test.ts`.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { DiscoveryItem } from "@arilla/ui";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CredentialShell } from "./giris/credential-shell.tsx";
import { KesfetView } from "./kesfet/kesfet-view.tsx";
import { formResultTarget } from "./lib/form-result-focus.ts";
import { TrendlerView } from "./trendler/trendler-view.tsx";

const giris = join(import.meta.dirname, "giris");

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return pages(path);
    return name === "page.tsx" || name === "credential-shell.tsx" ? [path] : [];
  });
}

const headingLevels = (html: string) => [...html.matchAll(/<h([1-6])/g)].map((m) => Number(m[1]));

describe("giriş sayfaları", () => {
  it("atlama bağlantısı düzenden, hedefi her sayfanın main bölgesinden gelir", () => {
    expect(readFileSync(join(giris, "layout.tsx"), "utf8")).toContain("<SkipLink>");
    for (const path of pages(giris)) {
      const source = readFileSync(path, "utf8");
      if (!source.includes("styles.panel")) continue; // ortak kabuğu kullanan sayfa
      expect(source, path).toMatch(
        /<main\s+id="icerik"\s+tabIndex=\{-1\}\s+className=\{styles\.panel\}/,
      );
    }
  });

  it("ortak kabuk tek main ve tek h1 üretir", () => {
    const html = renderToStaticMarkup(
      createElement(CredentialShell, { titleId: "t", title: "Başlık" } as never),
    );
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html).toContain('id="icerik"');
    expect(headingLevels(html)).toEqual([1]);
  });
});

describe("Keşfet başlık sırası", () => {
  const item = (id: string) =>
    ({ id, href: `/urun/${id}`, title: `Ürün ${id}`, imageUrl: null }) as unknown as DiscoveryItem;

  it.each([
    ["yalnız seçilmiş ürünler", { curated: [item("1")], organic: [] }],
    ["kişisel bölümle", { personal: [item("2")], curated: [item("1")], organic: [item("3")] }],
  ])("%s: seviye atlanmaz", (_name, props) => {
    const levels = headingLevels(renderToStaticMarkup(createElement(KesfetView, props)));
    expect(levels[0]).toBe(1);
    levels.reduce((previous, level) => {
      expect(level).toBeLessThanOrEqual(previous + 1);
      return level;
    });
  });
});

describe("Trendler başlık sırası", () => {
  it("sekme paneli h2 taşır, kart başlıkları seviye atlamaz", () => {
    const trends = [1, 2, 3].map((id) => ({
      id,
      slug: `trend-${id}`,
      title: `Trend ${id}`,
      description: "Açıklama",
      category: "style",
      trendType: "evergreen",
      featured: true,
      activeNow: true,
      heroImageUrl: null,
      heroSource: null,
      productCount: 4,
      thumbnails: [],
      heroCandidates: [],
    }));
    const props = {
      trends,
      taxonomy: { categories: [] },
      showcases: [],
    } as unknown as Parameters<typeof TrendlerView>[0];
    const levels = headingLevels(renderToStaticMarkup(createElement(TrendlerView, props)));
    expect(levels.slice(0, 3)).toEqual([1, 2, 3]);
    levels.reduce((previous, level) => {
      expect(level).toBeLessThanOrEqual(previous + 1);
      return level;
    });
  });
});

describe("form sonucunda odak", () => {
  const node = (matches: boolean, found: Record<string, unknown>) =>
    ({
      matches: () => matches,
      querySelector: (selector: string) => found[selector] ?? null,
    }) as unknown as HTMLElement;

  it("önce hatalı alan", () => {
    const field = {};
    const root = node(false, {
      "[aria-invalid='true']": field,
      "[data-form-result]": {},
    });
    expect(formResultTarget(root)).toBe(field);
  });

  it("alan hatası yoksa uyarı, sonuç panelinin kendisi de hedef olabilir", () => {
    const notice = {};
    expect(formResultTarget(node(false, { "[data-form-result]": notice }))).toBe(notice);
    const panel = node(true, {});
    expect(formResultTarget(panel)).toBe(panel);
  });
});
