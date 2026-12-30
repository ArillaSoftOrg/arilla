// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { patchViewState, readViewState, replaceHash } from "./trend-view-state.ts";

/**
 * /trendler son duzeltmeler (karar 0360): kapak odak varsayilani, kucuk kart baslik siniri, her
 * genislikte tasmaya bagli kaydirma oklari, iskelet yuksekligi (CLS) ve gecmis kaydinda gorunum durumu.
 */
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

function rule(css: string, selector: string): string {
  const start = css.lastIndexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`kural yok: ${selector}`);
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

describe("stil kurallari", () => {
  const css = read("./trendler-editorial.module.css");

  it("buyuk kart kapaginda varsayilan odak ust bolumdedir; yonetimdeki odak noktasi oncelikli", () => {
    const body = rule(css, ".featureMedia .coverImage");
    expect(body).toContain("object-position: var(--cover-focal, 50% 18%);");
  });

  it.each([".plainTitle", ".compactTitle"])("%s en cok uc satir", (selector) => {
    const body = rule(css, selector);
    expect(body).toContain("-webkit-line-clamp: 3;");
    expect(body).toContain("overflow: hidden;");
  });

  it("detay basligi kirpilmaz", () => {
    const detail = read("./trend-detail.module.css");
    expect(rule(detail, ".title")).not.toContain("line-clamp");
  });

  it("kaydirma oklari telefona ozel degil: tasma kurallari medya sorgusunun disindadir", () => {
    const arrowRule = '.tabScroller[data-overflow] .tabHint[data-dir="end"] {';
    const at = css.indexOf(arrowRule);
    expect(at).toBeGreaterThan(0);
    // Kuralin onunde acik blok kalmamali: kural ust duzeyde (medya sorgusu disinda) tanimli.
    const before = css.slice(0, at);
    const depthAtRule = [...before].reduce(
      (d, ch) => d + (ch === "{" ? 1 : ch === "}" ? -1 : 0),
      0,
    );
    expect(depthAtRule).toBe(0);
  });

  it("iskelet en az bir ekran yuksekligindedir (altbilgi ilk ekranda kalip kaymasin)", () => {
    const page = read("./trendler.module.css");
    expect(rule(page, ".skeletonPage")).toContain("min-height: 100svh;");
    expect(read("./trend-skeleton.tsx")).toContain("styles.skeletonPage");
    // Icerik de en az ayni yukseklikte: kisa icerik altbilgiyi ilk ekrana cekmez.
    expect(rule(css, ".page")).toContain("min-height: 100svh;");
  });

  it("buyuk kart yazisi her sekmenin ilk kartinda gosterilir", () => {
    expect(read("./trendler-view.tsx")).toMatch(/eager=\{eagerFirst\}\s+cta\s*\/>/);
  });
});

describe("gorunum durumu (history.state)", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/trendler");
  });
  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("bos kayitta bos durum doner", () => {
    expect(readViewState()).toEqual({});
  });

  it("yamalar birlestirilir; Next alanlari korunur; adres degismez", () => {
    window.history.replaceState({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: ["x"] }, "");
    patchViewState({ open: true });
    patchViewState({ y: 1234.4 });
    expect(readViewState()).toEqual({ open: true, y: 1234.4 });
    expect(window.history.state.__NA).toBe(true);
    expect(window.history.state.__PRIVATE_NEXTJS_INTERNALS_TREE).toEqual(["x"]);
    expect(window.location.pathname).toBe("/trendler");
  });

  it("capa degisimi gorunum durumunu silmez", () => {
    patchViewState({ open: true, y: 700 });
    replaceHash("#trend-moda-aksesuar");
    expect(window.location.hash).toBe("#trend-moda-aksesuar");
    expect(readViewState()).toEqual({ open: true, y: 700 });
  });

  it("gecersiz degerler yok sayilir", () => {
    window.history.replaceState({ trendlerView: { open: "evet", y: -5 } }, "");
    expect(readViewState()).toEqual({ open: undefined, y: undefined });
    window.history.replaceState({ trendlerView: { y: Number.NaN } }, "");
    expect(readViewState().y).toBeUndefined();
  });
});
