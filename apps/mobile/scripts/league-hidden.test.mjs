// İlk yayın sürümünde lig/ManiPuan uygulamada görünmez (karar: 2 Ocak 2027).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("Hesabım lig kartını çizmez", () => {
  const account = read("../src/app/account.tsx");
  assert.match(account, /const LEAGUE_VISIBLE: boolean = false;/);
  assert.match(account, /LEAGUE_VISIBLE \? <LeagueCard/);
});

test("yaş notu ve mağaza açıklaması ManiPuan'dan söz etmez", () => {
  for (const path of ["../src/lib/age.ts", "../store/listing-tr.md"]) {
    assert.doesNotMatch(read(path), /ManiPuan \d|Lig/);
  }
});
