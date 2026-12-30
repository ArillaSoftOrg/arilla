import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Ust bardaki profil harfi: zemin `--ink`, harf `--paper`. Renk kuralin kendisinde durur;
 * sohbet ust bari (`.chatAvatar`) `--ink` verdigi icin miras alinan renk harfi gorunmez yapar.
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const rule = (css: string, selector: string) => {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`kural yok: ${selector}`);
  return css.slice(start, css.indexOf("}", start));
};

const hex = (css: string, selector: string, name: string) => {
  const value = new RegExp(`\\s${name}:\\s*(#[0-9a-f]{6});`, "i").exec(rule(css, selector))?.[1];
  if (!value) throw new Error(`deger yok: ${selector} ${name}`);
  return value;
};

const luminance = (color: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe("ust bar profil harfi", () => {
  const header = read("../../../packages/ui/src/HomeHeader.module.css");
  const tokens = read("../../../packages/ui/src/tokens.css");

  it("kendi rengini tanimlar", () => {
    const avatar = rule(header, ".accountAvatarImage");
    expect(avatar).toMatch(/\n\s+color: var\(--paper\);/);
    expect(avatar).toContain("var(--ink);");
  });

  it.each([":root", ':root[data-theme="dark"]'])("%s temasinda okunur", (theme) => {
    const ratio = contrast(hex(tokens, theme, "--paper"), hex(tokens, theme, "--ink"));
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});
