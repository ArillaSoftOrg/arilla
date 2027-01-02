// Web ve mobil parite (karar 0390, 0416): grafik sunucu modelinin her alanını kullanır ve
// dönem, uç değer ya da cümle kurmaz. Sunucu tarafı paritesi apps/web'dedir.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const contract = read("../../../packages/core/src/mobile/contract.ts");
const chart = read("../src/ui/price-history.tsx");

const block = contract.slice(
  contract.indexOf("export interface MobilePriceHistoryPoint"),
  contract.indexOf("export interface MobileError"),
);
const fields = [...block.matchAll(/(?:^\s+|[{;] )(\w+)\??:/gm)].map((match) => match[1]);

test("sözleşmedeki her fiyat geçmişi alanı ekranda kullanılır", () => {
  assert.ok(fields.length > 20, `alan bulunamadı: ${fields.length}`);
  const unused = [...new Set(fields)].filter(
    (field) => !new RegExp(`(\\.${field}\\b|\\b${field}[,} ]|"${field}")`).test(chart),
  );
  assert.deepEqual(unused, []);
});

test("mobil grafik tutar biçimlemez ve sıralamaz", () => {
  assert.doesNotMatch(chart, /toLocaleString|Intl\.|formatTRY|\/ 100\b|\.sort\(/);
});
