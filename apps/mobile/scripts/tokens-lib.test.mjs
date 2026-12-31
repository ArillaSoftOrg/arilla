// Çalıştır: node --test scripts/*.test.mjs (npm test içinde). Harici bağımlılık yok.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  block,
  buildThemes,
  declarations,
  generate,
  resolveAll,
  resolveColor,
} from "./tokens-lib.mjs";

const cssPath = new URL("../../../packages/ui/src/tokens.css", import.meta.url);
const semanticPath = new URL("../../../packages/ui/src/semantic.css", import.meta.url);
const tokensTsPath = new URL("../src/ui/tokens.ts", import.meta.url);

test("renk değerleri aynen geçer, camelCase anahtara döner", () => {
  assert.deepEqual(resolveAll({ "ink-muted": "#636363", scrim: "rgba(0, 0, 0, 0.6)" }), {
    inkMuted: "#636363",
    scrim: "rgba(0, 0, 0, 0.6)",
  });
});

test("tek başına var() takma adı çözülür", () => {
  assert.equal(resolveColor("b", { a: "#111111", b: "var(--a)" }), "#111111");
});

test("zincirleme takma adlar çözülür", () => {
  const ctx = { a: "#123456", b: "var(--a)", c: "var(--b)", d: "var(--c)" };
  assert.equal(resolveColor("d", ctx), "#123456");
});

test("her tema kendi bağlamında çözülür: koyu geçersiz kılma takma adın hedefini değiştirir", () => {
  const light = { base: "#ffffff", alias: "var(--base)" };
  const dark = { base: "#000000" };
  const { light: l, dark: d } = buildThemes(light, dark);
  assert.equal(l.alias, "#ffffff");
  assert.equal(d.alias, "#000000");
});

test("koyu temada takma adın kendisi geçersiz kılınırsa koyu değer kullanılır", () => {
  const { light, dark } = buildThemes(
    { surface: "#f4f4f4", mat: "var(--surface)" },
    { mat: "#d7d9da" },
  );
  assert.equal(light.mat, "#f4f4f4");
  assert.equal(dark.mat, "#d7d9da");
});

test("açık tema, koyu geçersiz kılmalardan etkilenmez", () => {
  const { light } = buildThemes({ a: "#111111", b: "var(--a)" }, { a: "#eeeeee", b: "#222222" });
  assert.deepEqual(light, { a: "#111111", b: "#111111" });
});

test("yedek değer yalnız hedef tanımsızken kullanılır", () => {
  assert.equal(resolveColor("x", { x: "var(--yok, #abcdef)" }), "#abcdef");
  assert.equal(resolveColor("x", { x: "var(--var, #abcdef)", var: "#010101" }), "#010101");
  assert.equal(resolveColor("x", { x: "var(--y, var(--z))", z: "#0a0a0a" }), "#0a0a0a");
});

test("döngüsel başvuru, zinciri adlandıran bir hata fırlatır", () => {
  assert.throws(
    () => resolveAll({ a: "var(--b)", b: "var(--a)" }),
    /döngüsel var\(\) başvurusu: a -> b -> a/,
  );
  assert.throws(() => resolveAll({ a: "var(--a)" }), /döngüsel/);
});

test("yedeksiz tanımsız başvuru, başvuranı adlandıran bir hata fırlatır", () => {
  assert.throws(() => resolveAll({ a: "var(--b)", b: "var(--yok)" }), /tanımsız belirteç --yok/);
});

test("renk olmayan değerler üretilmez; var() zinciri sonunda renk değilse de", () => {
  const ctx = {
    size: "1rem",
    body: "var(--size)",
    mixed: "color-mix(in srgb, #fff 40%, #000)",
    compound: "1px solid #fff",
    ring: "var(--size) solid #fff",
  };
  assert.deepEqual(resolveAll(ctx), {});
});

test("yalnız bir temada renge çözülen belirteç iki çıktıdan da çıkarılır; anahtarlar eşleşir", () => {
  const { light, dark, skipped } = buildThemes(
    { brand: "#00ff00", label: "var(--brand)", plain: "#101010" },
    { label: "color-mix(in srgb, var(--brand) 40%, #000)" },
  );
  assert.deepEqual(skipped, ["label"]);
  assert.deepEqual(Object.keys(light), Object.keys(dark));
  assert.deepEqual(Object.keys(light), ["brand", "plain"]);
});

test("belirteç adları kodda özel durum değildir: rastgele adlar aynı kurala uyar", () => {
  const { light, dark } = buildThemes(
    { zzz: "#aaaaaa", yyy: "var(--zzz)", xxx: "var(--yyy)" },
    { zzz: "#bbbbbb" },
  );
  assert.deepEqual(light, { zzz: "#aaaaaa", yyy: "#aaaaaa", xxx: "#aaaaaa" });
  assert.deepEqual(dark, { zzz: "#bbbbbb", yyy: "#bbbbbb", xxx: "#bbbbbb" });
});

test("declarations ve block: yorum atılmış metinden bildirimleri okur", () => {
  const css = ':root { --a: #fff; --b: var(--a); }\n:root[data-theme="dark"] { --a: #000; }';
  assert.deepEqual(declarations(block(css, ":root {")), { a: "#fff", b: "var(--a)" });
  assert.deepEqual(declarations(block(css, ':root[data-theme="dark"]')), { a: "#000" });
});

test("üretici idempotenttir: aynı girdi aynı çıktıyı verir, çıktı bir sonraki girdiyi etkilemez", () => {
  const css = readFileSync(cssPath, "utf8");
  assert.equal(generate(css).text, generate(css).text);
});

test("gerçek tokens.css: açık ve koyu anahtarları eşleşir, hiçbir değer boş değildir", () => {
  const { light, dark } = generate(readFileSync(cssPath, "utf8"));
  assert.deepEqual(Object.keys(dark), Object.keys(light));
  for (const [key, value] of [...Object.entries(light), ...Object.entries(dark)]) {
    assert.match(value, /^(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))$/, key);
  }
});

test("gerçek tokens.css: takma ad olan --media-mat belirteçleri iki temada da üretilir (karar 0347)", () => {
  const { light, dark } = generate(readFileSync(cssPath, "utf8"));
  for (const key of ["mediaMat", "mediaMatGap"]) {
    assert.ok(key in light && key in dark, `${key} iki temada da olmalı`);
  }
  assert.equal(light.mediaMat, light.surface);
  assert.equal(light.mediaMatGap, light.surfaceRaised);
  assert.notEqual(dark.mediaMat, dark.surface);
});

test("src/ui/tokens.ts, tokens.css'ten üretilenle birebir aynıdır (elle düzenlenmez)", () => {
  const sources = [cssPath, semanticPath].map((path) => readFileSync(path, "utf8"));
  assert.equal(readFileSync(tokensTsPath, "utf8"), generate(...sources).text);
});

test("bileşik değerler (var() sonrası ek içerik) takma ad sayılmaz", () => {
  const ctx = { a: "#111111", b: "var(--a) solid", c: "var(--a) var(--a)", d: "var(--a))" };
  assert.deepEqual(resolveAll(ctx), { a: "#111111" });
});

test("seçili durum ve eylem rolleri web'in semantic.css değerleridir (karar 0384, 0394)", () => {
  const sources = [cssPath, semanticPath].map((path) => readFileSync(path, "utf8"));
  const { light, dark } = generate(...sources);
  assert.deepEqual([light.selectedBg, light.selectedInk], ["#ebfcc5", "#101010"]);
  assert.deepEqual([dark.selectedBg, dark.selectedInk], ["#252f19", "#b5f522"]);
  for (const theme of [light, dark]) {
    assert.equal(theme.brandActionBg, theme.brand);
    assert.equal(theme.brandActionInk, theme.onBrand);
    assert.equal(theme.actionBg, theme.accent);
  }
});
