/**
 * Etiketli arama katalogu icin insan inceleme paketi (karar 0304). Veritabanisiz.
 *
 *   node --experimental-transform-types --no-warnings scripts/search-labels.ts export <cikti.csv>
 *   node --experimental-transform-types --no-warnings scripts/search-labels.ts import <doldurulmus.csv>
 *
 * `import` yalniz `type`, `kind` ve `annotator` dolu satirlari `human` yapar; sonra kapi tabani
 * SEARCH_GATE_WRITE=1 ile yenilenir.
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  type LabeledCatalog,
  mergeReviewCsv,
  reviewCsv,
  validateCatalog,
} from "../src/search/eval/benchmark/labels.ts";

const FIXTURE = new URL(
  "../src/search/eval/benchmark/fixtures/labeled-catalog.json",
  import.meta.url,
);

const [command, file] = process.argv.slice(2);
if ((command !== "export" && command !== "import") || !file) {
  console.error("kullanim: search-labels.ts export|import <dosya.csv>");
  process.exit(2);
}
const catalog = JSON.parse(readFileSync(FIXTURE, "utf8")) as LabeledCatalog;
if (command === "export") {
  writeFileSync(file, reviewCsv(catalog.products));
  const pending = catalog.products.filter((p) => p.labelSource !== "human").length;
  console.log(`${pending} taslak kayit yazildi`);
} else {
  const merged = mergeReviewCsv(catalog, readFileSync(file, "utf8"));
  const errors = [...merged.errors, ...validateCatalog(merged.catalog)];
  if (errors.length > 0) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  writeFileSync(FIXTURE, `${JSON.stringify(merged.catalog, null, 1)}\n`);
  console.log(`${merged.applied} insan onayli kayit islendi`);
}
