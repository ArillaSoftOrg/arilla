import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

describe("Keşfet masonry sözleşmesi", () => {
  it("görünüm ortak DiscoveryGrid yerine Keşfet masonry'sini kullanır", () => {
    const view = read("kesfet-view.tsx");
    expect(view).toContain("DiscoverGrid");
    expect(read("discover-grid.tsx")).toContain("DiscoverMasonry");
    expect(readFileSync(new URL("../page.tsx", import.meta.url), "utf8")).toContain("DiscoverGrid");
    expect(read("discover-masonry.tsx")).toContain("MasonryGrid");
    expect(view).not.toContain("DiscoveryGrid");
  });

  it("kart tek bağlantı, ilk satır eager, gerisi lazy", () => {
    const card = read("discover-card.tsx");
    expect((card.match(/<a /g) ?? []).length).toBe(1);
    expect(card).toContain('priority ? "eager" : "lazy"');
  });

  it("hover ve animasyonlar reduced-motion ve hover medya sorgusuna bağlı", () => {
    const css = read("discover.module.css");
    expect(css).toContain("(hover: hover) and (prefers-reduced-motion: no-preference)");
    expect(css).toContain("border-radius: var(--radius-lg)");
    const grid = readFileSync(
      new URL("../lib/masonry/masonry-grid.module.css", import.meta.url),
      "utf8",
    );
    expect(grid).toMatch(/grid-template-columns: repeat\(4/);
    expect(grid).toMatch(/grid-template-columns: repeat\(5/);
  });

  it("yedek kartlar gizli gelir, yalnız Keşfet ızgarası dengeleme kipini açar (karar 0368)", () => {
    const grid = read("discover-grid.tsx");
    expect(grid).toContain("balance={reserve.length > 0}");
    expect(grid).toMatch(/reserve\.map[\s\S]*pooled/);
    const view = read("kesfet-view.tsx");
    // Yedekler görünenlerle ve birbiriyle tekrar etmez; bölümler arası kaynak karışmaz.
    expect(view).toContain("taken.has(item.id)");
    expect(view).toContain("reserve={curatedExtra}");
    expect(view).toContain("reserve={organicExtra}");
    const masonry = readFileSync(
      new URL("../lib/masonry/masonry-grid.tsx", import.meta.url),
      "utf8",
    );
    // Ana sayfa (`fill`) ve sohbet dengeleme kipini kullanmaz.
    expect(readFileSync(new URL("../page.tsx", import.meta.url), "utf8")).not.toContain("reserve=");
    expect(masonry).toContain("balance = false");
    expect(masonry).toContain("if (fillRef.current) growPool(list, first);");
  });
});
