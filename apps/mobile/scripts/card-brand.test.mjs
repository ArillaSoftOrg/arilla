import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cardBrand } from "../src/lib/card-brand.ts";

const rule = (path) =>
  readFileSync(new URL(path, import.meta.url), "utf8").match(
    /PLACEHOLDER_BRAND =\s*(\/.*\/i);/,
  )?.[1];

test("yer tutucu marka listesi web kartıyla aynıdır (karar 0399)", () => {
  const web = rule("../../../packages/ui/src/card-brand.ts");
  assert.ok(web);
  assert.equal(rule("../src/lib/card-brand.ts"), web);
});

test("yer tutucu ve boş marka yazılmaz", () => {
  for (const value of ["Diğer", " markasız ", "Genel Markalar", "", null, undefined]) {
    assert.equal(cardBrand(value), null);
  }
  assert.equal(cardBrand(" Giysa "), "Giysa");
});
