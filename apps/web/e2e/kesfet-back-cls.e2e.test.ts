/**
 * `/kesfet` geri dönüş konumu ve yerleşim kayması (CLS) — gerçek başsız Chrome (CDP), gerçek sunucu.
 * Sunucu `PRODUCT_ACCESS=open` ile, test AYNI izole yerel DB'yle (DATABASE_URL, DATABASE_URL_OWNER)
 * çalışmalıdır; uzak adres görülürse test durur. Test bugünün `discovery_slot` satırlarını yedekleyip
 * kendi verisini yazar, sonunda geri yükler.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3427 E2E_SHOT_DIR=/yol pnpm --filter @arilla/web test:e2e kesfet-back-cls
 *
 * Her genişlik (320/390/768/1024/1440/1710) ve her temada (açık/koyu): yatay taşma yok; ilk yükleme CLS'i
 * ≤ 0,1; ürün detayına gidip geri dönünce kaydırma konumu korunur ve geri dönüş CLS'i ≤ 0,1.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDatabase } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, type CdpPage, findChrome } from "./cdp.ts";

function requireLocal(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} tanımlı değil`);
  const host = new URL(value).hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
    throw new Error(`${name} yerel değil (${host}); E2E yalnızca yerelde çalışır.`);
  }
  return value;
}

const BASE = requireLocal("E2E_BASE_URL").replace(/\/+$/, "");
const CHROME = findChrome();
const SHOTS = process.env.E2E_SHOT_DIR;
const TAG = `kf${Date.now().toString(36)}`;
const IMAGE_HOST = "img.kesfet-test.example";
/** Görsel başına yapay CDN gecikmesi (varsayılan 250 ms): oran, yüklenince değişir. */
const IMAGE_DELAY_MS = Number(process.env.E2E_IMAGE_DELAY_MS ?? 250);
const WIDTHS = [320, 390, 768, 1024, 1440, 1710] as const;
const THEMES = ["light", "dark"] as const;
/** Karışık görsel oranları (dikey, kare, yatay): gerçek katalogdaki çeşitliliği taklit eder. */
const SIZES = [
  [400, 600],
  [427, 427],
  [400, 500],
  [500, 400],
  [360, 640],
  [400, 533],
  [600, 400],
  [450, 450],
] as const;

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await owner.query(text, params)).rows as T[];

let browser: Browser;
let page: CdpPage;
let backup: { slot_date: string; position: number; product_id: string; source: string }[] = [];
const slugs: string[] = [];
const today = new Date().toISOString().slice(0, 10);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(expression: string, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await page.evaluate<boolean>(`Boolean(${expression})`)) return;
    await sleep(100);
  }
  throw new Error(`zaman aşımı: ${expression.slice(0, 120)}`);
}
async function shot(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(), "base64"));
}
function svg(index: number): Buffer {
  const [w, h] = SIZES[index % SIZES.length] ?? [400, 500];
  const hue = (index * 47) % 360;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#fff"/><rect x="${w * 0.2}" y="${h * 0.12}" width="${w * 0.6}" height="${h * 0.76}" rx="18" fill="hsl(${hue} 35% 80%)"/></svg>`,
  );
}

/** Izgara(lar) ölçüldü: `data-masonry=ready` (görsellerin oturması için ayrıca beklenir). */
const READY = `[...document.querySelectorAll('ul[role="list"]')].filter((u) => u.querySelector("img")).length > 0 && [...document.querySelectorAll('ul[role="list"]')].filter((u) => u.querySelector("img")).every((u) => u.dataset.masonry === "ready")`;

async function cls(): Promise<number> {
  return page.evaluate<number>(`new Promise((resolve) => {
    let v = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) v += e.value; })
      .observe({ type: "layout-shift", buffered: true });
    setTimeout(() => resolve(v), 300);
  })`);
}

beforeAll(async () => {
  if (!CHROME) return;
  backup = await q(
    "SELECT slot_date::text, position, product_id::text, source FROM discovery_slot WHERE slot_date = $1",
    [today],
  );
  await q("DELETE FROM discovery_slot WHERE slot_date = $1", [today]);
  for (let i = 0; i < 32; i++) {
    const slug = `${TAG}-${i}`;
    slugs.push(slug);
    const r = await q<{ id: string }>(
      `INSERT INTO product (slug, title, primary_image_url, min_price, in_stock_count, offer_count)
       VALUES ($1,$2,$3,$4,1,2) RETURNING id`,
      [
        slug,
        `Keşfet test ürünü ${i + 1} ${"uzun başlık ".repeat(i % 4)}`.trim(),
        `https://${IMAGE_HOST}/p${i}.svg`,
        19_900 + i * 3_170,
      ],
    );
    await q(
      "INSERT INTO discovery_slot (slot_date, position, product_id, source) VALUES ($1,$2,$3,$4)",
      [today, i + 1, r[0]?.id, i < 20 ? "curated" : "organic"],
    );
  }
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.serveHost(
    IMAGE_HOST,
    (url) => {
      const m = /\/p(\d+)\.svg/.exec(url);
      return m ? { body: svg(Number(m[1])), type: "image/svg+xml" } : null;
    },
    IMAGE_DELAY_MS,
  );
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });`,
  });
}, 120_000);

afterAll(async () => {
  if (!CHROME) return;
  await browser?.quit();
  await q("DELETE FROM discovery_slot WHERE slot_date = $1", [today]);
  await q("DELETE FROM product WHERE slug = ANY($1)", [slugs]);
  for (const row of backup) {
    await q(
      "INSERT INTO discovery_slot (slot_date, position, product_id, source) VALUES ($1,$2,$3,$4)",
      [row.slot_date, row.position, row.product_id, row.source],
    );
  }
  await owner.end();
}, 60_000);

describe.skipIf(!CHROME)("/kesfet geri dönüş ve CLS", () => {
  for (const theme of THEMES) {
    for (const width of WIDTHS) {
      it(`${width} px ${theme}: taşma yok, CLS ≤ 0,1, geri dönüşte konum korunur`, async () => {
        await page.setViewport({ width, height: width < 768 ? 800 : 900, touch: width < 768 });
        await page.setColorScheme(theme);
        await page.goto("about:blank");
        await page.goto(`${BASE}/kesfet`);
        await until(READY);
        await page.evaluate("document.fonts.ready.then(() => true)");
        await sleep(1500);

        const loadCls = await cls();
        const overflow = await page.evaluate<boolean>(
          "document.documentElement.scrollWidth > window.innerWidth",
        );
        await shot(`kesfet-${width}-${theme}-top`);

        // İkinci ızgaranın ortasında bir ürün: sayfanın yarısından aşağıda.
        const target = slugs[26] ?? "";
        const selector = `a[href="/urun/${target}"]`;
        await page.evaluate(
          `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "center" })`,
        );
        await sleep(700);
        const before = await page.evaluate<number>("Math.round(window.scrollY)");
        const docBefore = await page.evaluate<number>("document.documentElement.scrollHeight");
        await page.click(selector);
        await until(`location.pathname === "/urun/${target}"`);
        await sleep(500);
        const clsBeforeBack = await page.evaluate<number>("window.__cls");
        await page.evaluate("history.back()");
        await until(`location.pathname === "/kesfet" && ${READY}`);
        await sleep(2500);
        const after = await page.evaluate<number>("Math.round(window.scrollY)");
        const backCls = await page.evaluate<number>("window.__cls");
        // Yumuşak gezinmede sayaç belge boyunca birikir: yalnız geri dönüşün payı.
        const reload = backCls < clsBeforeBack;
        const backShift = reload ? backCls : backCls - clsBeforeBack;
        await shot(`kesfet-${width}-${theme}-back`);

        const line = `METRIC ${width}px ${theme} loadCLS=${loadCls.toFixed(4)} backCLS=${backShift.toFixed(4)} scroll ${before}->${after} (doc ${docBefore}) overflow=${overflow}`;
        console.info(line);
        if (SHOTS) appendFileSync(join(SHOTS, "metrics.txt"), `${line}\n`);
        expect(overflow).toBe(false);
        expect(loadCls).toBeLessThanOrEqual(0.1);
        expect(Math.abs(after - before)).toBeLessThanOrEqual(2);
        expect(backShift).toBeLessThanOrEqual(0.1);
      }, 90_000);
    }
  }
});
