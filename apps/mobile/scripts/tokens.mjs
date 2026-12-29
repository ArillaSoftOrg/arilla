// Renkler web'in tek kaynağından (packages/ui/src/tokens.css) üretilir; koda elle renk yazılmaz.
// Dönüştürme mantığı tokens-lib.mjs içindedir (testi: tokens-lib.test.mjs).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { generate } from "./tokens-lib.mjs";

const root = new URL("../", import.meta.url);
const { text, skipped } = generate(
  readFileSync(new URL("../../packages/ui/src/tokens.css", root), "utf8"),
);
if (skipped.length > 0) {
  console.warn(`tokens: yalnız bir temada renge çözüldüğü için üretilmedi: ${skipped.join(", ")}`);
}
writeFileSync(fileURLToPath(new URL("src/ui/tokens.ts", root)), text);
