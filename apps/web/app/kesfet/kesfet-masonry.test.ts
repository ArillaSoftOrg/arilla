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
    expect(css).toContain("--discover-radius: 22px");
    const grid = readFileSync(
      new URL("../lib/masonry/masonry-grid.module.css", import.meta.url),
      "utf8",
    );
    expect(grid).toMatch(/grid-template-columns: repeat\(4/);
    expect(grid).toMatch(/grid-template-columns: repeat\(5/);
  });

  it("günün seçimi boşken /kesfet ana sayfayla aynı vitrin yedeğini kullanır", () => {
    expect(read("page.tsx")).toContain("loadDiscoveryItems");
    expect(readFileSync(new URL("../page.tsx", import.meta.url), "utf8")).toContain(
      "loadDiscoveryItems",
    );
    expect(read("kesfet-view.tsx")).toContain("showcase");
  });
});
