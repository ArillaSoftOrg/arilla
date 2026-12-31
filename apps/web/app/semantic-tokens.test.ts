import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Karar 0376: semantik belirtecler yalnizca takma addir ve yalnizca web'e gider.
 * Rol ciftlerinin iki temada da okunakli oldugu burada hesaplanir.
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

function declarations(css: string, selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`blok yok: ${selector}`);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return new Map(
    [...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [
      m[1] as string,
      (m[2] as string).replace(/\s+/g, " ").trim(),
    ]),
  );
}

const tokens = strip(read("../../../packages/ui/src/tokens.css"));
const semanticCss = strip(read("../../../packages/ui/src/semantic.css"));
const semantic = declarations(semanticCss, ":root");
const light = declarations(tokens, ":root");
const themes = {
  acik: light,
  koyu: new Map([...light, ...declarations(tokens, ':root[data-theme="dark"]')]),
};

function hex(theme: Map<string, string>, name: string): string {
  const value = semantic.get(name) ?? theme.get(name);
  if (!value) throw new Error(`tanimsiz: ${name}`);
  const alias = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  if (alias) return hex(theme, alias);
  const mix = /^color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, var\((--[\w-]+)\)\)$/.exec(value);
  if (mix) {
    const [a, b] = [hex(theme, mix[1] as string), hex(theme, mix[3] as string)];
    const share = Number(mix[2]) / 100;
    return `#${[1, 3, 5]
      .map((i) =>
        Math.round(
          Number.parseInt(a.slice(i, i + 2), 16) * share +
            Number.parseInt(b.slice(i, i + 2), 16) * (1 - share),
        )
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
  }
  return value.toLowerCase();
}

function luminance(color: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("semantic.css", () => {
  it("tokens.css belirteclerini yeniden tanimlamaz", () => {
    expect([...semantic.keys()].filter((name) => light.has(name))).toEqual([]);
  });

  it("secili durum disinda yeni renk degeri icermez ve basvurdugu belirtecler vardir", () => {
    for (const [name, value] of semantic) {
      if (name.startsWith("--selected-")) continue;
      expect(value).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
      for (const [, ref] of value.matchAll(/var\((--[\w-]+)/g)) {
        expect(light.has(ref as string), ref).toBe(true);
      }
    }
  });

  it("birincil eylem: acik temada siyah zemin/beyaz metin, koyu temada tersi", () => {
    expect([hex(themes.acik, "--action-bg"), hex(themes.acik, "--action-ink")]).toEqual([
      "#0d0d0d",
      "#ffffff",
    ]);
    expect([hex(themes.koyu, "--action-bg"), hex(themes.koyu, "--action-ink")]).toEqual([
      "#f2f3f4",
      "#16181d",
    ]);
  });

  it.each([
    ["--action-ink", "--action-bg"],
    ["--action-ink", "--action-bg-hover"],
    ["--brand-action-ink", "--brand-action-bg"],
    ["--brand-action-ink", "--brand-action-bg-hover"],
    ["--ai-ink", "--ai-bg"],
    ["--ink", "--ai-tint"],
    ["--savings-ink", "--paper"],
    ["--avatar-ink", "--avatar-bg"],
  ])("%s, %s uzerinde iki temada da en az 4.5:1", (ink, ground) => {
    for (const theme of Object.values(themes)) {
      expect(contrast(hex(theme, ink), hex(theme, ground))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("secili durum belirtecleri iki temada karar 0384 degerleridir", () => {
    const read3 = (map: Map<string, string>) =>
      ["--selected-bg", "--selected-bg-hover", "--selected-ink"].map((name) => map.get(name));
    expect(read3(semantic)).toEqual(["#ebfcc5", "#e2f9ad", "#101010"]);
    const dark = ["#252f19", "#2f3c1f", "#b5f522"];
    expect(read3(declarations(semanticCss, ':root[data-theme="dark"]'))).toEqual(dark);
    expect(read3(declarations(semanticCss, ':root:not([data-theme="light"])'))).toEqual(dark);
  });

  it.each(["--selected-bg", "--selected-bg-hover"])(
    "secili yazi %s uzerinde iki temada da en az 4.5:1",
    (ground) => {
      const darkTheme = new Map([
        ...semantic,
        ...declarations(semanticCss, ':root[data-theme="dark"]'),
      ]);
      for (const theme of [semantic, darkTheme]) {
        const ratio = contrast(theme.get("--selected-ink") ?? "", theme.get(ground) ?? "");
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it("web global stiline tokens.css'ten sonra eklenir", () => {
    expect(read("./globals.css")).toContain(
      '@import "@arilla/ui/tokens.css";\n@import "@arilla/ui/semantic.css";',
    );
  });
});
