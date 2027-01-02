// Web ve mobil parite (karar 0390): boş Kütüphane ile web /kaydettiklerim aynı cümleleri söyler;
// yazma alanının altında iki tarafta da yapay zekâ notu yoktur.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const web = read("../../web/app/kaydettiklerim/saved-copy.ts");
const library = read("../src/app/library.tsx");

test("boş durum başlığı ve açıklaması web ile aynıdır", () => {
  for (const key of ["emptyTitle", "emptyDescription"]) {
    const text = web.match(new RegExp(`${key}:\\s*"([^"]+)"`))?.[1];
    assert.ok(text, `${key} bulunamadı`);
    assert.ok(library.includes(`"${text}"`), `mobilde yok: ${text}`);
  }
});

test("yazma alanının altında yapay zekâ notu yoktur", () => {
  for (const path of ["../src/ui/composer.tsx", "../../web/app/sohbet/chat-client.tsx"]) {
    assert.doesNotMatch(read(path), /Yapay zekâ hata yapabilir|aiNote\b/);
  }
});
