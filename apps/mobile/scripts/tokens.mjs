// Renkler web'in tek kaynağından (packages/ui/src/tokens.css) üretilir; koda elle renk yazılmaz.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const css = readFileSync(new URL("../../packages/ui/src/tokens.css", root), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

function block(selector) {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`tokens.css: ${selector} yok`);
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

function colors(body) {
  const out = {};
  for (const [, name, value] of body.matchAll(
    /--([a-z-]+):\s*(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))/g,
  )) {
    out[name.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
  }
  return out;
}

const light = colors(block(":root {"));
const dark = { ...light, ...colors(block(':root[data-theme="dark"]')) };
// Biome'un biçimiyle aynı çıktı; CI farkı bununla yakalar.
const body = (values) =>
  Object.entries(values)
    .map(([key, value]) => `  ${key}: "${value}",\n`)
    .join("");
writeFileSync(
  fileURLToPath(new URL("src/ui/tokens.ts", root)),
  `// ÜRETİLDİ: npm run tokens. Elle düzenleme; kaynak packages/ui/src/tokens.css.\nexport const light = {\n${body(light)}} as const;\nexport const dark: Record<keyof typeof light, string> = {\n${body(dark)}};\n`,
);
