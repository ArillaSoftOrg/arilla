// Web ve mobil parite (karar 0390, 0407): ürün ekranı `offerView`'un her alanını çizer ve
// kendi fiyat, stok ya da kur hesabını yapmaz. Sunucu tarafı paritesi apps/web'dedir.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const contract = read("../../../packages/core/src/mobile/contract.ts");
const screen = read("../src/ui/offers.tsx") + read("../src/app/product/[slug].tsx");

const block = contract.slice(
  contract.indexOf("export type MobileStockState"),
  contract.indexOf("export interface MobileOption {"),
);
const fields = [...block.matchAll(/(?:^\s+|[{;|] )(\w+)\??:/gm)].map((match) => match[1]);

test("sözleşmedeki her teklif alanı ekranda kullanılır", () => {
  assert.ok(fields.length > 30, `alan bulunamadı: ${fields.length}`);
  const unused = [...new Set(fields)].filter(
    (field) => !new RegExp(`(\\.${field}\\b|\\b${field}[,} ]|"${field}")`).test(screen),
  );
  assert.deepEqual(unused, []);
});

test("mobil ürün ekranı tutar hesaplamaz ve biçimlemez", () => {
  assert.doesNotMatch(screen, /toLocaleString|Intl\.|formatTRY|priceKurus|\/ 100\b|\.sort\(/);
});
