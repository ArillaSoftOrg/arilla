/**
 * Capraz dil esdegerlik fiksturu (karar 0225): Python urun rolu isi (`services/ingest/search_rules`) basligi
 * TS ile ayni asil ada indirmeli. Fikstur `docs/eval-data/rule-head-parity.json`; bu test TS'nin fiksturle
 * ayni oldugunu, Python testi (`test_search_rules.py`) Python'un ayni oldugunu denetler. Yerlesik set ya
 * da asil ad kurali degisirse: `UPDATE_RULE_FIXTURE=1 vitest run src/search/rules/parity-fixture.test.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT } from "./builtin.ts";
import { stripPatternOf } from "./classify.ts";
import { PAIR_CASES } from "./eval/cases.ts";
import { HOLDOUT_CASES } from "./eval/holdout.ts";
import { toCompiled } from "./repository.ts";
import { ruleHead } from "./title-head.ts";

const FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../../docs/eval-data/rule-head-parity.json",
);

const EXTRA = [
  "İPHONE 15 KILIF",
  "D+New Laptop CPU Cooling Fan",
  "N+ New CPU GPU Cooler",
  "Well Made-CPU+ GPU Cooling Fan Set",
  "iPhone 15+Kılıf",
  "Apple iPhone 15 + Kılıf Hediyeli",
  "Filtreli Fırçasız Kordonlu Süpürge",
  "Yeni yıl hediyesi kupa bardak seti",
  "Staubsaugerbeutel für Bosch – 10 Stück",
];

function build() {
  const strip = stripPatternOf(BUILTIN_RULE_SNAPSHOT);
  const titles = [
    ...new Set([...PAIR_CASES.map((c) => c.title), ...HOLDOUT_CASES.map((c) => c.title), ...EXTRA]),
  ];
  const compiled = toCompiled(BUILTIN_RULE_SNAPSHOT) as { product_role: unknown };
  return {
    note: "uretilen dosya: packages/core/src/search/rules/parity-fixture.test.ts",
    strip,
    product_role: compiled.product_role,
    heads: titles.map((title) => ({ title, head: ruleHead(title, strip) })),
  };
}

describe("capraz dil fiksturu", () => {
  it("TS ciktisi fiksturle ayni", () => {
    const current = build();
    if (process.env.UPDATE_RULE_FIXTURE === "1") {
      writeFileSync(FIXTURE, `${JSON.stringify(current, null, 2)}\n`, "utf8");
    }
    expect(JSON.parse(readFileSync(FIXTURE, "utf8"))).toEqual(current);
  });
});
