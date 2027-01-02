import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** Karar 0388: arayuz fontu iki alt kumeye bolunur; yalniz Latin + Turkce preload edilir. */
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const css = read("./globals.css");
const faces = [...css.matchAll(/@font-face\s*\{[^}]*\}/g)]
  .map((m) => m[0])
  .filter((face) => face.includes('"ManiCepte Sans"'));

function codepoints(face: string): Set<number> {
  const set = new Set<number>();
  const declaration = /unicode-range:\s*([^;]+);/.exec(face)?.[1] ?? "";
  for (const token of declaration.split(",")) {
    const [from, to] = token.trim().replace("U+", "").split("-");
    for (
      let cp = Number.parseInt(from ?? "", 16);
      cp <= Number.parseInt(to ?? from ?? "", 16);
      cp++
    )
      set.add(cp);
  }
  return set;
}

describe("arayuz fontu", () => {
  const [core, ext] = faces.map(codepoints);

  it("Turkce harflerin ve lira/euro isaretlerinin hepsi core alt kumededir", () => {
    for (const ch of "abcçdefgğhıijklmnoöprsştuüvyzABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZâîûÂÎÛ₺€→✓") {
      expect(core?.has(ch.codePointAt(0) as number), ch).toBe(true);
    }
  });

  it("alt kumeler cakismaz, 400-700 agirligi tasir ve swap kullanir", () => {
    expect(faces).toHaveLength(2);
    expect([...(core ?? [])].filter((cp) => ext?.has(cp))).toEqual([]);
    for (const face of faces) {
      expect(face).toContain("font-weight: 400 700;");
      expect(face).toContain("font-display: swap;");
    }
  });

  it("dosyalar depodadir, core kucuktur ve yalniz o preload edilir", () => {
    const layout = read("./layout.tsx");
    for (const face of faces) {
      const file = /url\("(\/fonts\/[^"]+)"\)/.exec(face)?.[1] ?? "";
      expect(existsSync(fileURLToPath(new URL(`../public${file}`, import.meta.url))), file).toBe(
        true,
      );
    }
    const coreFile = new URL("../public/fonts/manicepte-sans-v1-core.woff2", import.meta.url);
    expect(statSync(fileURLToPath(coreFile)).size).toBeLessThan(45 * 1024);
    expect(layout).toContain('preload("/fonts/manicepte-sans-v1-core.woff2"');
    expect(layout).not.toContain("manicepte-sans-v1-ext");
  });
});
