// Tanıtımdaki örnek veriler gerçek mağaza adı taşımaz ve temsili olduğu yazılır.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL(`../src/ui/onboarding/${path}`, import.meta.url), "utf8");

test("tanıtımda gerçek mağaza adı yok", () => {
  for (const path of ["classic/kit.tsx", "classic/drops.tsx"]) {
    assert.doesNotMatch(read(path), /Trendyol|n11|Pazarama|PttAVM|Hepsiburada|Amazon/);
  }
});

test("fiyat karşılaştırması temsili olduğunu söyler, bildirim adımı yok", () => {
  assert.match(read("dupe/scenes.tsx"), /Temsili fiyat karşılaştırması/);
  assert.doesNotMatch(read("dupe/index.tsx"), /DropsScene|PermissionPreview/);
});
