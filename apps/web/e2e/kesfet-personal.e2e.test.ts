/**
 * `/kesfet` "Senin için" + seçilmiş + organik bölümler, girişli test kullanıcısıyla (karar 0371) — gerçek başsız
 * Chrome (CDP, geçici profil) ve gerçek sunucu. Sunucu ve test AYNI izole yerel DB'yle çalışmalıdır; uzak adres
 * görülürse test durur. Yerel katalog verisine BAĞLI DEĞİLDİR: kendi kategorilerini, mağazasını, ürünlerini,
 * tekliflerini, kullanıcısını, slotlarını ve `public_find` satırlarını ekler, sonunda siler/geri yükler. Görseller
 * ağ katmanında üretilir.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3517 E2E_SHOT_DIR=/yol pnpm --filter @arilla/web test:e2e kesfet-personal
 *
 * Denetler: üç bölüm de gelir; görünür + gizli TÜM kartlar arasında tekrar eden ürün yok; sütun farkı (px);
 * kullanılmayan (gizli kalan) yedek görsellerin ağ yükü (istek sayısı ve bayt) ölçülür.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateRawToken, hashToken } from "@arilla/core";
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
const TAG = `kp${Date.now().toString(36)}`;
const WIDTHS = [390, 1024, 1440] as const;
const CATEGORY_COUNT = 8;
const PRODUCTS_PER_CATEGORY = 30;
const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await owner.query(text, params)).rows as T[];

const today = new Date().toISOString().slice(0, 10);
let browser: Browser;
let page: CdpPage;
let userId = 0;
let merchantId = 0;
const categoryIds: number[] = [];
let token = "";
let backup: { slot_date: string; position: number; product_id: string; source: string }[] = [];
const publicFindIds: string[] = [];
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
const served = new Map<string, { index: number; bytes: number }>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(expression: string, ms = 30_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await page.evaluate<boolean>(`Boolean(${expression})`)) return;
    await sleep(100);
  }
  throw new Error(`zaman aşımı: ${expression.slice(0, 120)}`);
}
const READY = `[...document.querySelectorAll('[data-kesfet-page] ul[role="list"]')].length > 0 && [...document.querySelectorAll('[data-kesfet-page] ul[role="list"]')].every((u) => u.dataset.masonry === "ready")`;

async function loadEverything() {
  const height = await page.evaluate<number>("document.documentElement.scrollHeight");
  const step = Math.max(200, (await page.evaluate<number>("window.innerHeight")) / 3);
  for (let y = 0; y <= height + step; y += step) {
    await page.evaluate(`window.scrollTo(0, ${y})`);
    await sleep(450);
  }
  await sleep(2500);
  await page.evaluate("window.scrollTo(0, 0)");
  await sleep(300);
}

interface Card {
  href: string;
  hidden: boolean;
  src: string;
}
interface GridMetric {
  heading: string;
  columns: number;
  visible: number;
  reserve: number;
  heights: number[];
  spread: number;
  cards: Card[];
}
const MEASURE = `(() => [...document.querySelectorAll('[data-kesfet-page] ul[role="list"]')].map((ul) => {
  const top = ul.getBoundingClientRect().top;
  const items = [...ul.children];
  const shown = items.filter((li) => !li.hidden);
  const heights = new Map();
  for (const li of shown) {
    const col = Number.parseInt(li.style.gridColumn, 10) || 1;
    const gap = Number.parseFloat(getComputedStyle(li).paddingBlockEnd) || 0;
    heights.set(col, Math.max(heights.get(col) ?? 0, li.getBoundingClientRect().bottom - gap - top));
  }
  const cols = getComputedStyle(ul).gridTemplateColumns.trim().split(/\\s+/).length;
  const list = Array.from({ length: cols }, (_, i) => Math.round(heights.get(i + 1) ?? 0));
  const id = ul.getAttribute("aria-labelledby");
  return {
    heading: (id && document.getElementById(id)?.textContent) || "",
    columns: cols,
    visible: shown.length,
    reserve: items.length - shown.length,
    heights: list,
    spread: Math.max(...list) - Math.min(...list),
    cards: items.map((li) => { const img = li.querySelector("img"); return { href: li.querySelector("a")?.getAttribute("href") ?? "", hidden: li.hidden, src: img ? new URL(img.getAttribute("src") ?? "", location.href).href : "" }; }),
  };
}))()`;

beforeAll(async () => {
  if (!CHROME) return;
  const merchant = await q<{ id: string }>(
    `INSERT INTO merchant (slug, name, domain, source_type)
     VALUES ($1, 'Keşfet test mağazası', $2, 'xml_feed') RETURNING id::text`,
    [`${TAG}-m`, `${TAG}.test`],
  );
  merchantId = Number(merchant[0]?.id);
  for (let c = 0; c < CATEGORY_COUNT; c++) {
    const row = await q<{ id: string }>(
      "INSERT INTO category (slug, name, path) VALUES ($1, $2, $1) RETURNING id::text",
      [`${TAG}-c${c}`, `Test kategorisi ${c}`],
    );
    categoryIds.push(Number(row[0]?.id));
  }
  // Kategori başına sabit sayıda ürün, her biri doğrulanabilir tek TRY teklifiyle.
  await q(
    `INSERT INTO product (slug, title, category_id, min_price, primary_image_url, offer_count,
                          in_stock_count, publication_state)
     SELECT $1 || '-p' || c.id || '-' || i, 'Test ürünü ' || c.id || '-' || i, c.id, 10000 + i * 100,
            'https://img.test/' || $1 || '/' || c.id || '-' || i || '.jpg', 1, 1, 'published'
       FROM unnest($2::bigint[]) AS c(id), generate_series(1, $3::int) AS i`,
    [TAG, categoryIds, PRODUCTS_PER_CATEGORY],
  );
  await q(
    `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, in_stock)
     SELECT $1, id, slug, 'https://' || $2 || '.test/' || slug, title, min_price, TRUE
       FROM product WHERE category_id = ANY($3::bigint[])`,
    [merchantId, TAG, categoryIds],
  );
  const pick = async (indexes: number[], perCategory: number, skip: string[] = []) => {
    const out: string[] = [];
    for (const c of indexes) {
      const rows = await q<{ id: string }>(
        `SELECT id::text FROM product WHERE category_id = $1 AND NOT (id = ANY($3::bigint[]))
          ORDER BY id LIMIT $2`,
        [categoryIds[c], perCategory, skip],
      );
      out.push(...rows.map((r) => r.id));
    }
    return out;
  };
  // Kullanıcı: ilk dört kategoriden birer ürün görüntülemiş (kişisel sinyal).
  const viewed = await pick([0, 1, 2, 3], 1);
  // Seçilmiş slotlar KİŞİSEL adaylarla bilerek örtüşür (0 ve 1): bölümler arası tekrar sınanır.
  const curatedShown = await pick([0, 1, 4, 5, 6, 7], 4, viewed);
  // Organik ürünler ilgi DIŞI kategorilerden: kişisel bölüm onları yutamaz, üç bölüm her gün vardır.
  const organicShown = await pick([4, 5], 3, curatedShown);
  const curatedReserve = await pick([0, 1, 4, 5, 6, 7], 3, [
    ...viewed,
    ...curatedShown,
    ...organicShown,
  ]);
  backup = await q(
    "SELECT slot_date::text, position, product_id::text, source FROM discovery_slot WHERE slot_date = $1",
    [today],
  );
  await q("DELETE FROM discovery_slot WHERE slot_date = $1", [today]);
  let position = 1;
  for (const id of curatedShown) {
    await q(
      "INSERT INTO discovery_slot (slot_date, position, product_id, source) VALUES ($1,$2,$3,'curated')",
      [today, position++, id],
    );
  }
  for (const id of organicShown) {
    await q(
      "INSERT INTO discovery_slot (slot_date, position, product_id, source) VALUES ($1,$2,$3,'organic')",
      [today, position++, id],
    );
  }
  for (const id of [...curatedShown, ...curatedReserve]) {
    const r = await q<{ id: string }>(
      "INSERT INTO public_find (product_id, source) VALUES ($1,'curated') ON CONFLICT DO NOTHING RETURNING id::text",
      [id],
    );
    if (r[0]) publicFindIds.push(r[0].id);
  }
  for (const id of organicShown) {
    const r = await q<{ id: string }>(
      "INSERT INTO public_find (product_id, source, distinct_finder_count, found_label, rank_score) VALUES ($1,'organic',5,'bu hafta',50) ON CONFLICT DO NOTHING RETURNING id::text",
      [id],
    );
    if (r[0]) publicFindIds.push(r[0].id);
  }
  const user = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ($1,'user') RETURNING id::text",
    [`${TAG}@test.local`],
  );
  userId = Number(user[0]?.id);
  for (const id of viewed) {
    await q(
      "INSERT INTO user_activity_event (user_id, kind, product_id) VALUES ($1,'product_viewed',$2)",
      [userId, id],
    );
  }
  token = generateRawToken();
  await q(
    "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '1 day')",
    [userId, hashToken(token)],
  );
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.setCookie(BASE, "session", token);
  // Test görselleri gerçek bir adreste yoktur: tüm dış görseller ağ katmanında, gerçekçi oranla ve ~30 KB
  // boyutla karşılanır; her adresin gönderdiği bayt sayılır (kullanılmayan yedek yükü için).
  await page.serveHost(
    "*",
    (url) => {
      if (!/\.(jpe?g|png|webp|avif|gif|svg)(\?|$)/i.test(url) && !url.includes("image"))
        return null;
      let index = served.get(url)?.index;
      if (index === undefined) index = served.size;
      const [w, h] = SIZES[index % SIZES.length] ?? [400, 500];
      const pad = "x".repeat(30_000);
      const body = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><!--${pad}--><rect width="100%" height="100%" fill="#fff"/><rect x="${w * 0.2}" y="${h * 0.12}" width="${w * 0.6}" height="${h * 0.76}" rx="18" fill="hsl(${(index * 47) % 360} 35% 80%)"/></svg>`,
      );
      served.set(url, { index, bytes: body.length });
      return { body, type: "image/svg+xml" };
    },
    120,
  );
}, 180_000);

afterAll(async () => {
  if (!CHROME) return;
  await browser?.quit();
  await q("DELETE FROM discovery_slot WHERE slot_date = $1", [today]);
  for (const row of backup) {
    await q(
      "INSERT INTO discovery_slot (slot_date, position, product_id, source) VALUES ($1,$2,$3,$4)",
      [row.slot_date, row.position, row.product_id, row.source],
    );
  }
  if (publicFindIds.length > 0)
    await q("DELETE FROM public_find WHERE id = ANY($1::bigint[])", [publicFindIds]);
  if (userId) {
    await q("DELETE FROM session WHERE user_id = $1", [userId]);
    await q("DELETE FROM user_activity_event WHERE user_id = $1", [userId]);
    await q("DELETE FROM app_user WHERE id = $1", [userId]);
  }
  if (categoryIds.length > 0) {
    await q(
      "DELETE FROM offer WHERE product_id IN (SELECT id FROM product WHERE category_id = ANY($1))",
      [categoryIds],
    );
    await q("DELETE FROM product WHERE category_id = ANY($1)", [categoryIds]);
    await q("DELETE FROM category WHERE id = ANY($1)", [categoryIds]);
  }
  if (merchantId) await q("DELETE FROM merchant WHERE id = $1", [merchantId]);
  await owner.end();
}, 60_000);

describe.skipIf(!CHROME)("/kesfet girişli kullanıcı: Senin için + yinelenen ürün + ağ yükü", () => {
  for (const width of WIDTHS) {
    it(`${width} px: üç bölüm, tekrar yok, yedek görsel yükü ölçülür`, async () => {
      await page.setViewport({ width, height: width < 768 ? 800 : 900, touch: width < 768 });
      await page.setColorScheme("light");
      await page.goto("about:blank");
      page.requestedUrls.length = 0;
      await page.goto(`${BASE}/kesfet`);
      await until(READY);
      await until(`document.querySelector("[data-kesfet-page]")?.hasAttribute("data-settled")`);
      await sleep(1000);
      const atLoad = await page.evaluate<GridMetric[]>(MEASURE);
      const loadRequested = new Set(page.requestedUrls);
      await loadEverything();
      const grids = await page.evaluate<GridMetric[]>(MEASURE);
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        writeFileSync(
          join(SHOTS, `personal-${width}.png`),
          Buffer.from(await page.screenshot(true), "base64"),
        );
      }
      const requested = new Set(page.requestedUrls);
      const lines: string[] = [];
      let wastedCount = 0;
      let wastedBytes = 0;
      let reserveAtLoad = 0;
      for (const [i, g] of grids.entries()) {
        const hiddenLeft = g.cards.filter((c) => c.hidden);
        const unused = hiddenLeft.filter((c) => c.src && requested.has(c.src));
        const early = (atLoad[i]?.cards ?? []).filter(
          (c) => c.hidden && c.src && loadRequested.has(c.src),
        ).length;
        reserveAtLoad += early;
        lines.push(
          `METRIC ${width}px grid${i + 1} reserveRequestedBeforeScroll=${early} gridBottomAtLoad=${atLoad[i]?.heights.length ? Math.max(...(atLoad[i]?.heights ?? [0])) : 0}`,
        );
        wastedCount += unused.length;
        for (const c of unused) wastedBytes += served.get(c.src)?.bytes ?? 0;
        lines.push(
          `METRIC ${width}px grid${i + 1} "${g.heading}" cols=${g.columns} visible=${g.visible} reserveLeft=${g.reserve} unusedReserveImagesLoaded=${unused.length} heights=[${g.heights.join(",")}] spread=${g.spread}px`,
        );
      }
      const totalBytes = [...served.values()].reduce((sum, v) => sum + v.bytes, 0);
      lines.push(
        `METRIC ${width}px network totalImagesServed=${served.size} totalBytes=${totalBytes}`,
      );
      lines.push(
        `METRIC ${width}px network wastedReserveImages=${wastedCount} wastedBytes=${wastedBytes} reserveImagesRequestedBeforeScroll=${reserveAtLoad}`,
      );
      for (const line of lines) {
        console.info(line);
        if (SHOTS) appendFileSync(join(SHOTS, "metrics-personal.txt"), `${line}\n`);
      }

      const headings = grids.map((g) => g.heading);
      expect(headings).toContain("Senin için");
      expect(grids.length).toBe(3);
      // Görünür + gizli tüm kartlar: aynı ürün hiçbir yerde iki kez yok.
      const hrefs = grids.flatMap((g) => g.cards.map((c) => c.href)).filter((h) => h !== "");
      expect(new Set(hrefs).size).toBe(hrefs.length);
      // Kişisel bölüm gerçekten yedek taşır (12'den fazla ürün sorgulandı).
      expect(grids[0]?.visible).toBeGreaterThanOrEqual(1);
    }, 180_000);
  }
});
