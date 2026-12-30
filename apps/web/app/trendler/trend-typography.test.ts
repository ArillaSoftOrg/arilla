// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { TrendMeta } from "./trend-meta.tsx";

/**
 * /trendler nihai tipografi: koleksiyon basliklari sans (IBM Plex Sans), orta kalinlik, italik degil;
 * italik serif yalniz sayfa ve ana bolum basliklarinda. Bilgi satiri basligin altinda
 * "kategori · urun sayisi"; kategori yoksa yalniz urun sayisi (etiket uretilmez).
 */
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

/** `.sinif { ... }` govdesi (SON eslesen, tek seviye). */
function rule(css: string, selector: string): string {
  const start = css.lastIndexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`kural yok: ${selector}`);
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

describe("koleksiyon basliklari: sans, orta kalinlik, italik yok", () => {
  const editorial = read("./trendler-editorial.module.css");
  const detail = read("./trend-detail.module.css");
  const titles: [string, string, string][] = [
    ["editorial", ".featureTitle", editorial],
    ["editorial", ".plainTitle", editorial],
    ["editorial", ".compactTitle", editorial],
    ["detail", ".title", detail],
    ["detail", ".relatedTitle", detail],
  ];

  it.each(titles)("%s %s serif/italik kullanmaz, orta kalinliktadir", (_f, selector, css) => {
    const body = rule(css, selector);
    expect(body).not.toContain("italic");
    expect(body).not.toContain("Instrument Serif");
    expect(body).toContain("font-weight: var(--font-weight-medium);");
  });

  it("sayfa ve ana bolum basliklari italik serif kalir", () => {
    expect(rule(editorial, ".pageTitle")).toContain("Instrument Serif");
    expect(rule(editorial, ".pageTitle")).toContain("font-style: italic;");
    expect(rule(detail, ".productsTitle")).toContain("font-style: italic;");
    expect(rule(detail, ".continueTitle")).toContain("font-style: italic;");
  });

  it("aciklama mobilde en fazla uc satir", () => {
    expect(rule(editorial, ".plainDescription")).toContain("-webkit-line-clamp: 3;");
    expect(editorial).toMatch(/\.featureDescription \{[^}]*-webkit-line-clamp: 3;/);
  });
});

describe("TrendMeta", () => {
  function render(props: { category: string | null; productCount: number }) {
    const host = document.createElement("div");
    document.body.append(host);
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(host);
    act(() => root.render(createElement(TrendMeta, props)));
    return { host, done: () => act(() => root.unmount()) };
  }

  it("kategori ve urun sayisi tek satirda, kategori once", () => {
    const { host, done } = render({ category: "Moda & Aksesuar", productCount: 1234 });
    const parts = [...host.querySelectorAll("p > span")].map((s) => s.textContent);
    expect(parts).toEqual(["Moda & Aksesuar", "1.234 ürün"]);
    done();
  });

  it("kategori yoksa yapay etiket uretilmez: yalniz urun sayisi", () => {
    const { host, done } = render({ category: null, productCount: 0 });
    expect([...host.querySelectorAll("p > span")].map((s) => s.textContent)).toEqual(["0 ürün"]);
    done();
  });

  it("ayirici nokta metin degil CSS'tir (okuyucuya yansimaz) ve satir basina inince kirpilir", () => {
    const css = read("./trend-meta.module.css");
    expect(rule(css, ".meta")).toContain("overflow: clip;");
    expect(rule(css, ".meta")).toContain("flex-wrap: wrap;");
    expect(rule(css, ".count")).toContain("white-space: nowrap;");
    expect(css).toContain(".category + .count::before");
    const { host, done } = render({ category: "A", productCount: 2 });
    expect(host.textContent).toBe("A2 ürün");
    done();
  });
});
