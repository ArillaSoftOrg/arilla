/**
 * `/kesfet` bölüm sonlarındaki sütun boşlukları (karar 0368) — gerçek başsız Chrome (CDP, geçici profil;
 * kullanıcının Chrome sekmelerine dokunmaz), gerçek sunucu. Sunucu `PRODUCT_ACCESS=open` ile, test AYNI
 * izole yerel DB'yle çalışmalıdır; uzak adres görülürse test durur. Test bugünün `discovery_slot` ve
 * kendi eklediği `public_find` satırlarını yazar, sonunda temizler/geri yükler.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3427 E2E_SHOT_DIR=/yol pnpm --filter @arilla/web test:e2e kesfet-column-balance
 *
 * Her genişlik (320/390/768/1024/1440/1710) ve her temada: tüm görseller yüklendikten sonra her ızgarada
 * en uzun ve en kısa sütun arasındaki fark (px) ölçülür ve `METRIC` satırı olarak yazılır; eklenen ürün
 * sayısı, tekrar eden ürün, doğal oran, başlıklar, taşma ve CLS denetlenir.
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
const TAG = `kb${Date.now().toString(36)}`;
const IMAGE_HOST = "img.kesfet-balance.example";
const IMAGE_DELAY_MS = Number(process.env.E2E_IMAGE_DELAY_MS ?? 120);
/** Ölçülen en büyük kabul edilebilir sütun farkı (px). */
const MAX_SPREAD = Number(process.env.E2E_MAX_SPREAD ?? 120);
const WIDTHS = [320, 390, 768, 1024, 1440, 1710] as const;
const THEMES = ["light", "dark"] as const;
const SIZES = [
  [400, 600],
  [427, 427],
  [400, 500],
  [500, 400],
  [360, 640],
  [400, 533],
  [600, 400],
  [450, 450],
  [380, 570],
  [520, 400],
] as const;
/** Sunucunun günlük slotla getirdiği ürün sayıları (bugünkü 20 + organik) ve hazır yedek sayıları. */
const CURATED_SHOWN = 20;
const ORGANIC_SHOWN = 7;
const CURATED_RESERVE = 14;
const ORGANIC_RESERVE = 12;

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await owner.query(text, params)).rows as T[];

let browser: Browser;
let page: CdpPage;
let backup: { slot_date: string; position: number; product_id: string; source: string }[] = [];
const slugs: string[] = [];
const productIds: string[] = [];
const today = new Date().toISOString().slice(0, 10);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(expression: string, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await page.evaluate<boolean>(`Boolean(${expression})`)) return;
    await sleep(100);
  }
  throw new Error(`zaman aşımı: ${expression.slice(0, 120)}`);
}
async function shot(name: string, full = false) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(full), "base64"));
}
function svg(index: number): Buffer {
  const [w, h] = SIZES[index % SIZES.length] ?? [400, 500];
  const hue = (index * 47) % 360;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#fff"/><rect x="${w * 0.2}" y="${h * 0.12}" width="${w * 0.6}" height="${h * 0.76}" rx="18" fill="hsl(${hue} 35% 80%)"/></svg>`,
  );
}

const READY = `[...document.querySelectorAll('[data-kesfet-page] ul[role="list"]')].length > 0 && [...document.querySelectorAll('[data-kesfet-page] ul[role="list"]')].every((u) => u.dataset.masonry === "ready")`;

/** Sayfayı baştan sona kaydırarak tüm (tembel) görsellerin yüklenmesini sağlar, sonra başa döner. */
async function loadEverything() {
  const height = await page.evaluate<number>("document.documentElement.scrollHeight");
  // Okuyan bir kullanıcı hızı: ekranın üçte biri her ~0,4 sn (≈700-900 px/sn).
  const step = Math.max(200, (await page.evaluate<number>("window.innerHeight")) / 3);
  for (let y = 0; y <= height + step; y += step) {
    await page.evaluate(`window.scrollTo(0, ${y})`);
    await sleep(IMAGE_DELAY_MS + 280);
  }
  await until(
    `[...document.querySelectorAll('[data-kesfet-page] li:not([hidden]) img')].every((i) => i.complete)`,
    30_000,
  );
  await sleep(900);
  await page.evaluate("window.scrollTo(0, 0)");
  await sleep(300);
}

interface GridMetric {
  heading: string;
  columns: number;
  visible: number;
  hidden: number;
  state: string;
  heights: number[];
  spread: number;
  hrefs: string[];
  unframed: number;
}

/** Her ızgara için sütun yükseklikleri: görünür kartın alt kenarı (kart altı boşluğu hariç). */
const MEASURE = `(() => [...document.querySelectorAll('[data-kesfet-page] ul[role="list"]')].map((ul) => {
  const top = ul.getBoundingClientRect().top;
  const items = [...ul.children];
  const shown = items.filter((li) => !li.hidden);
  const heights = new Map();
  for (const li of shown) {
    const col = Number.parseInt(li.style.gridColumn, 10) || 1;
    const gap = Number.parseFloat(getComputedStyle(li).paddingBlockEnd) || 0;
    const bottom = li.getBoundingClientRect().bottom - gap - top;
    heights.set(col, Math.max(heights.get(col) ?? 0, bottom));
  }
  const cols = getComputedStyle(ul).gridTemplateColumns.trim().split(/\\s+/).length;
  const list = Array.from({ length: cols }, (_, i) => Math.round(heights.get(i + 1) ?? 0));
  const section = ul.closest("section");
  const id = ul.getAttribute("aria-labelledby");
  return {
    heading: (id && document.getElementById(id)?.textContent) || "",
    columns: cols,
    visible: shown.length,
    hidden: items.length - shown.length,
    state: ul.dataset.balance ?? "-",
    heights: list,
    spread: Math.max(...list) - Math.min(...list),
    hrefs: items.map((li) => li.querySelector("a")?.getAttribute("href") ?? ""),
    unframed: shown.filter((li) => { const m = li.querySelector("[data-smart-media]"); return m && m.querySelector("img") && m.dataset.smart === undefined; }).length,
  };
}))()`;

beforeAll(async () => {
  if (!CHROME) return;
  backup = await q(
    "SELECT slot_date::text, position, product_id::text, source FROM discovery_slot WHERE slot_date = $1",
    [today],
  );
  await q("DELETE FROM discovery_slot WHERE slot_date = $1", [today]);
  const total = CURATED_SHOWN + ORGANIC_SHOWN + CURATED_RESERVE + ORGANIC_RESERVE;
  for (let i = 0; i < total; i++) {
    const slug = `${TAG}-${i}`;
    slugs.push(slug);
    const r = await q<{ id: string }>(
      `INSERT INTO product (slug, title, primary_image_url, min_price, in_stock_count, offer_count)
       VALUES ($1,$2,$3,$4,1,2) RETURNING id`,
      [
        slug,
        `Denge test ürünü ${i + 1} ${"uzun başlık ".repeat(i % 4)}`.trim(),
        `https://${IMAGE_HOST}/p${i}.svg`,
        19_900 + i * 3_170,
      ],
    );
    const id = r[0]?.id ?? "";
    productIds.push(id);
    const curatedShown = i < CURATED_SHOWN;
    const organicShown = !curatedShown && i < CURATED_SHOWN + ORGANIC_SHOWN;
    const curatedReserve =
      i >= CURATED_SHOWN + ORGANIC_SHOWN && i < CURATED_SHOWN + ORGANIC_SHOWN + CURATED_RESERVE;
    if (curatedShown || organicShown) {
      await q(
        "INSERT INTO discovery_slot (slot_date, position, product_id, source) VALUES ($1,$2,$3,$4)",
        [today, i + 1, id, curatedShown ? "curated" : "organic"],
      );
    }
    if (curatedShown || curatedReserve) {
      await q("INSERT INTO public_find (product_id, source) VALUES ($1,'curated')", [id]);
    } else {
      await q(
        "INSERT INTO public_find (product_id, source, distinct_finder_count, found_label, rank_score) VALUES ($1,'organic',5,'bu hafta',$2)",
        [id, 100 - i],
      );
    }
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
    source: `window.__cls = 0; window.__shifts = []; window.__lcp = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true }); new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; window.__shifts.push({ t: Math.round(e.startTime), v: Number(e.value.toFixed(4)), n: (e.sources || []).slice(0, 3).map((s) => { const n = s.node; const el = n && (n.nodeType === 1 ? n : n.parentElement); const a = el && (el.closest("li") || el).querySelector && (el.closest("li") || el).querySelector("a"); return (el ? el.tagName : "?") + ":" + ((a && a.getAttribute("href")) || (el && el.className) || "") + " " + Math.round(s.previousRect.y) + "->" + Math.round(s.currentRect.y); }) }); } }).observe({ type: "layout-shift", buffered: true });`,
  });
}, 180_000);

afterAll(async () => {
  if (!CHROME) return;
  await browser?.quit();
  await q("DELETE FROM discovery_slot WHERE slot_date = $1", [today]);
  if (productIds.length > 0) {
    await q("DELETE FROM public_find WHERE product_id = ANY($1::bigint[])", [productIds]);
    await q("DELETE FROM product WHERE id = ANY($1::bigint[])", [productIds]);
  }
  for (const row of backup) {
    await q(
      "INSERT INTO discovery_slot (slot_date, position, product_id, source) VALUES ($1,$2,$3,$4)",
      [row.slot_date, row.position, row.product_id, row.source],
    );
  }
  await owner.end();
}, 60_000);

describe.skipIf(!CHROME)("/kesfet bölüm sonu sütun dengesi", () => {
  for (const theme of THEMES) {
    for (const width of WIDTHS) {
      it(`${width} px ${theme}: sütun farkı küçük, tekrar yok, oranlar ve başlıklar korunur`, async () => {
        await page.setViewport({ width, height: width < 768 ? 800 : 900, touch: width < 768 });
        await page.setColorScheme(theme);
        await page.goto("about:blank");
        await page.goto(`${BASE}/kesfet`);
        await until(READY);
        await page.evaluate("document.fonts.ready.then(() => true)");
        await until(`document.querySelector("[data-kesfet-page]")?.hasAttribute("data-settled")`);
        const loadCls = await page.evaluate<number>("window.__cls");
        await loadEverything();
        await sleep(1200);

        const grids = await page.evaluate<GridMetric[]>(MEASURE);
        const overflow = await page.evaluate<boolean>(
          "document.documentElement.scrollWidth > window.innerWidth",
        );
        const cls = await page.evaluate<number>("window.__cls");
        await shot(`balance-${width}-${theme}`, true);
        if (cls > 0.05) {
          const shifts = await page.evaluate<unknown>("window.__shifts");
          console.info(`SHIFTS ${width}px ${theme} ${JSON.stringify(shifts)}`);
        }

        const shown = [CURATED_SHOWN, ORGANIC_SHOWN];
        const lines = grids.map((g, i) => {
          const added = g.visible - (shown[i] ?? g.visible);
          return `METRIC ${width}px ${theme} grid${i + 1} "${g.heading}" cols=${g.columns} visible=${g.visible} reserve=${g.hidden} state=${g.state} added=${added} heights=[${g.heights.join(",")}] spread=${g.spread}px`;
        });
        for (const line of lines) {
          console.info(line);
          if (SHOTS) appendFileSync(join(SHOTS, "metrics.txt"), `${line}\n`);
        }
        const clsLine = `METRIC ${width}px ${theme} loadCLS=${loadCls.toFixed(4)} totalCLS=${cls.toFixed(4)} overflow=${overflow}`;
        console.info(clsLine);
        if (SHOTS) appendFileSync(join(SHOTS, "metrics.txt"), `${clsLine}\n`);

        expect(overflow).toBe(false);
        expect(loadCls).toBeLessThanOrEqual(0.1);
        expect(grids.length).toBe(2);
        const hrefs = grids.flatMap((g) =>
          g.hrefs.filter((h, i) => h !== "" && i < g.visible + g.hidden),
        );
        // Aynı ürün hiçbir ızgarada (görünür ya da gizli) ve ızgaralar arasında tekrar etmez.
        expect(new Set(hrefs).size).toBe(hrefs.length);
        for (const [i, g] of grids.entries()) {
          // Başlıklar korunur; her bölüm en az günlük ürünlerini gösterir.
          expect(g.heading.length).toBeGreaterThan(0);
          expect(g.visible).toBeGreaterThanOrEqual(shown[i] ?? 0);
          // Doğal oran: görünür her kart çerçevelenmiş (kare/4:5 yer tutucuda kalmaz).
          expect(g.unframed).toBe(0);
          expect(g.spread).toBeLessThanOrEqual(MAX_SPREAD);
        }
      }, 120_000);
    }
  }

  for (const width of [390, 1440] as const) {
    it(`${width} px: dengelenmiş sayfada ürüne gidip geri dönünce konum korunur, CLS ≤ 0,1`, async () => {
      await page.setViewport({ width, height: width < 768 ? 800 : 900, touch: width < 768 });
      await page.setColorScheme("light");
      await page.goto("about:blank");
      await page.goto(`${BASE}/kesfet`);
      await until(READY);
      await until(`document.querySelector("[data-kesfet-page]")?.hasAttribute("data-settled")`);
      await loadEverything();
      await sleep(1000);
      // Organik ızgaradaki (dengelenmiş) bir ürün ekranın ortasına getirilir.
      const target = slugs[CURATED_SHOWN + 2] ?? "";
      const selector = `a[href="/urun/${target}"]`;
      await page.evaluate(
        `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "center" })`,
      );
      await sleep(700);
      const before = await page.evaluate<number>("Math.round(window.scrollY)");
      await page.click(selector);
      await until(`location.pathname === "/urun/${target}"`);
      await sleep(500);
      const clsBeforeBack = await page.evaluate<number>("window.__cls");
      await page.evaluate("history.back()");
      await until(`location.pathname === "/kesfet" && ${READY}`);
      await sleep(2500);
      const after = await page.evaluate<number>("Math.round(window.scrollY)");
      const backCls = await page.evaluate<number>("window.__cls");
      const backShift = backCls < clsBeforeBack ? backCls : backCls - clsBeforeBack;
      const line = `METRIC ${width}px back scroll ${before}->${after} backCLS=${backShift.toFixed(4)}`;
      console.info(line);
      if (SHOTS) appendFileSync(join(SHOTS, "metrics.txt"), `${line}\n`);
      expect(Math.abs(after - before)).toBeLessThanOrEqual(2);
      expect(backShift).toBeLessThanOrEqual(0.1);
    }, 120_000);
  }

  // İlk boyama (LCP): yedek kartlar ilk ekranı geciktirmemeli. Karşılaştırma için aynı test taban sürümde de koşulur.
  for (const width of [390, 1440] as const) {
    it(`${width} px: LCP ölçümü`, async () => {
      const samples: number[] = [];
      await page.setViewport({ width, height: width < 768 ? 800 : 900, touch: width < 768 });
      await page.setColorScheme("light");
      for (let i = 0; i < 5; i++) {
        await page.goto("about:blank");
        await page.goto(`${BASE}/kesfet`);
        await until(`document.querySelector("[data-kesfet-page]")?.hasAttribute("data-settled")`);
        await sleep(1200);
        samples.push(await page.evaluate<number>("window.__lcp"));
      }
      samples.sort((a, b) => a - b);
      const median = samples[2] ?? 0;
      const line = `METRIC ${width}px LCP median=${Math.round(median)}ms samples=[${samples.map(Math.round).join(",")}]`;
      console.info(line);
      if (SHOTS) appendFileSync(join(SHOTS, "metrics.txt"), `${line}\n`);
      expect(median).toBeGreaterThan(0);
    }, 120_000);
  }
});
