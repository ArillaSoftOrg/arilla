import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Karar 0347: /trendler kolaj ve detay urun karosu zemini temadan bagimsiz tek kural olarak
 * `--media-mat` / `--media-mat-gap` belirtecinden okunur; temaya gore degeri `tokens.css` degistirir
 * (cihaz tercihi ve elle secim ayni blokta esit tutulur, bkz. theme-tokens.test.ts).
 */
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

/** `.sinif { ... }` govdesi (SON eslesen, tek seviye): sonraki kural ortak/oncekini ezer. */
function rule(css: string, selector: string): string {
  const start = css.lastIndexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`kural yok: ${selector}`);
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

describe("/trendler urun mat yuzeyi (karar 0347)", () => {
  const editorial = read("./trendler-editorial.module.css");
  const detail = read("./trend-detail.module.css");

  it("kolaj karolari ve ayirici belirtecten okunur", () => {
    expect(rule(editorial, ".collage")).toContain("background: var(--media-mat-gap);");
    expect(rule(editorial, ".collageTile")).toContain("background: var(--media-mat);");
    expect(rule(editorial, ".collagePlaceholder")).toContain("background: var(--media-mat);");
  });

  it("detay urun karosu belirtecten okunur", () => {
    expect(rule(detail, ".tile")).toContain("background: var(--media-mat);");
  });

  it("koyu temaya ozel secici, filtre ya da gomulu renk yoktur", () => {
    for (const css of [editorial, detail]) {
      expect(css).not.toMatch(/data-theme="dark"/);
      expect(css).not.toMatch(/prefers-color-scheme/);
      expect(css).not.toMatch(/filter:\s*brightness/);
      expect(css).not.toMatch(/--feature-ink/);
    }
  });

  it("fotograf kirpilmaz ve kuculmez: contain + multiply + ince pay", () => {
    expect(rule(editorial, ".collageImage")).toContain("object-fit: contain;");
    expect(rule(editorial, ".collageImage")).toContain("mix-blend-mode: multiply;");
    expect(rule(editorial, ".collageImage")).toContain("padding: 4%;");
    expect(rule(detail, ".tile .image")).toContain("object-fit: contain;");
    expect(rule(detail, ".tile .image")).toContain("mix-blend-mode: multiply;");
    expect(rule(detail, ".tile .image")).toContain("padding: 4%;");
  });
});
