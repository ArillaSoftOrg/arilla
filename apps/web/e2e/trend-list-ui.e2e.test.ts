/**
 * `/trendler` liste son düzeltmeleri (karar 0360) — gerçek başsız Chrome (CDP), gerçek sunucu.
 * Sunucu `TRENDS_TERM_READ=on` ile ve test AYNI izole yerel DB'yle (DATABASE_URL, DATABASE_URL_OWNER)
 * çalışmalıdır; uzak adres görülürse test durur.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3412 E2E_SHOT_DIR=/yol pnpm --filter @arilla/web test:e2e trend-list-ui
 *
 * Kapsam: büyük kartta "Koleksiyonu keşfet →", küçük kartta en çok üç satır başlık (detayda tam başlık),
 * kaydırma oklarının gerçek taşmayla eşleşmesi (her genişlikte), detaydan geri dönüşte seçili sekme +
 * kaydırma konumu + "Tüm koleksiyonlar" durumu, 768/1024/1440 px'te yükleme CLS'i.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateRawToken, hashToken } from "@arilla/core";
import { rejectAll, serializeConsent } from "@arilla/core/cookie-consent";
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
const TAG = `tl${Date.now().toString(36)}`;
const LONG_TITLE =
  "Kış Akşamlarını Sıcacık Geçirmek İsteyenler İçin Uzun Soluklu Dekoratif Ev Aksesuarları ve Mutfak Düzeni Önerileri";

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await owner.query(text, params)).rows as T[];
const consent = encodeURIComponent(serializeConsent(rejectAll()));

let browser: Browser;
let page: CdpPage;
let longSlug = "";

async function shot(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(), "base64"));
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(expression: string, ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await page.evaluate<boolean>(`Boolean(${expression})`)) return;
    await sleep(100);
  }
  throw new Error(`zaman aşımı: ${expression.slice(0, 120)}`);
}
/** Öğeyi görünür alana getirip gerçek fare tıklaması yapar. */
async function realClick(selector: string) {
  await page.evaluate(
    `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "center" })`,
  );
  await sleep(120);
  await page.click(selector);
}
async function open(path: string, width = 1440) {
  await page.setViewport({ width, height: 900 });
  await page.goto(`${BASE}${path}`);
  // Akış bitti (iskelet gitti) ve React bağlandı (sekme düğmesi etkileşimli).
  await until(
    `!document.querySelector("[aria-busy=true]") && document.querySelector('[role=tab]') &&
     Object.keys(document.querySelector('[role=tab]')).some((k) => k.startsWith("__reactProps"))`,
  );
  await page.evaluate("document.fonts.ready.then(() => true)");
  await sleep(300);
}

beforeAll(async () => {
  if (!CHROME) return;
  const u = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ($1, 'admin') RETURNING id",
    [`${TAG}-admin@test.local`],
  );
  const token = generateRawToken();
  await q(
    "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '4 hours')",
    [u[0]?.id, hashToken(token)],
  );
  const brand = await q<{ id: string }>(
    "INSERT INTO brand (slug, name, name_norm) VALUES ($1,'M','m') RETURNING id",
    [`${TAG}-b`],
  );
  const products: number[] = [];
  for (let i = 0; i < 5; i++) {
    const r = await q<{ id: string }>(
      `INSERT INTO product (slug, title, brand_id, primary_image_url, min_price, in_stock_count, offer_count)
       VALUES ($1,$2,$3,'https://img.test.example/p.jpg',$4,1,2) RETURNING id`,
      [`${TAG}-p${i}`, `Ürün ${i}`, brand[0]?.id, 10_000 + i],
    );
    products.push(Number(r[0]?.id));
  }
  const cats = await q<{ slug: string }>(
    "SELECT slug FROM trend_term WHERE kind = 'category' ORDER BY sort_order",
  );
  let order = 200;
  for (const [ci, c] of cats.entries()) {
    // Her kategoriye 5 koleksiyon: ilki büyük kart, kalanı küçük kartlar; ilk kategoride uzun başlık.
    for (let k = 0; k < 5; k++) {
      const long = ci === 0 && k === 1;
      const slug = `${TAG}-${c.slug}-${k}`;
      if (long) longSlug = slug;
      const r = await q<{ id: string }>(
        `INSERT INTO trend (slug, title, description, category, trend_type, status, featured, sort_order)
         VALUES ($1,$2,'Açıklama','genel','evergreen','published',$3,$4) RETURNING id`,
        [slug, long ? LONG_TITLE : `${TAG} ${c.slug} ${k}`, ci === 0, order++],
      );
      const id = Number(r[0]?.id);
      for (const [i, p] of products.entries()) {
        await q("INSERT INTO trend_product (trend_id, product_id, sort_order) VALUES ($1,$2,$3)", [
          id,
          p,
          i,
        ]);
      }
      await q("DELETE FROM trend_term_link WHERE trend_id = $1", [id]);
      await q(
        `INSERT INTO trend_term_link (trend_id, term_id, kind, role, sort_order, source)
         SELECT $1, id, kind, 'primary', 0, 'editor' FROM trend_term WHERE slug = $2`,
        [id, c.slug],
      );
    }
  }
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.setCookie(BASE, "session", token);
  await page.setCookie(BASE, "cookie_consent", consent);
}, 180_000);

afterAll(async () => {
  await browser?.close();
  if (CHROME) await owner.query("DELETE FROM trend WHERE slug LIKE $1", [`${TAG}-%`]);
  await owner.end();
});

describe.skipIf(!CHROME)("/trendler liste son düzeltmeleri", () => {
  it("her sekmenin büyük kartında 'Koleksiyonu keşfet →' vardır ve bağlantı başlıktadır", async () => {
    await open("/trendler");
    const info = await page.evaluate<{ tabs: number; ok: boolean[] }>(`(async () => {
      const tabs = [...document.querySelectorAll('[role=tab]')];
      const ok = [];
      for (const t of tabs) {
        t.click();
        await new Promise((r) => setTimeout(r, 60));
        const lead = document.querySelector('[role=tabpanel]:not([hidden]) article');
        const cta = lead?.querySelector('p[aria-hidden=true]');
        ok.push(Boolean(cta && /Koleksiyonu keşfet/.test(cta.textContent) && lead.querySelectorAll('a').length === 1));
      }
      return { tabs: tabs.length, ok };
    })()`);
    expect(info.tabs).toBeGreaterThan(2);
    expect(info.ok.every(Boolean)).toBe(true);
    await shot("liste-buyuk-kart-cta");
  }, 60_000);

  it("küçük kartlarda başlık en çok üç satır; DOM ve detayda tam başlık", async () => {
    for (const width of [390, 1440]) {
      await open("/trendler", width);
      await page.evaluate("document.querySelector('[role=tab]').click()");
      await sleep(150);
      const m = await page.evaluate<{
        clamp: string;
        lines: number;
        full: string;
        allLines: number;
      }>(`(() => {
        const h = [...document.querySelectorAll('[role=tabpanel]:not([hidden]) article h3')]
          .find((x) => x.textContent.includes("Mutfak Düzeni"));
        const cs = getComputedStyle(h);
        const lh = parseFloat(cs.lineHeight);
        document.querySelector('details').open = true;
        const all = [...document.querySelectorAll('#trend-all article h3')].find((x) => x.textContent.includes("Mutfak Düzeni"));
        const acs = getComputedStyle(all);
        return { clamp: cs.webkitLineClamp, lines: Math.round(h.getBoundingClientRect().height / lh),
                 full: h.textContent, allLines: Math.round(all.getBoundingClientRect().height / parseFloat(acs.lineHeight)) };
      })()`);
      expect(m.clamp).toBe("3");
      expect(m.lines).toBeLessThanOrEqual(3);
      expect(m.allLines).toBeLessThanOrEqual(3);
      expect(m.full).toBe(LONG_TITLE);
    }
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(`${BASE}/trendler/${longSlug}`);
    await until("document.querySelector('h1')");
    expect(await page.evaluate<string>("document.querySelector('h1').textContent")).toBe(
      LONG_TITLE,
    );
    // Başlığa tıklama alanı kırpmadan etkilenmez: kartın herhangi bir yeri bağlantıyı açar.
    await open("/trendler", 390);
    await page.evaluate("document.querySelector('[role=tab]').click()");
    const hit = await page.evaluate<boolean>(`(() => {
      const card = [...document.querySelectorAll('[role=tabpanel]:not([hidden]) article')].find((a) => a.textContent.includes("Mutfak Düzeni"));
      card.scrollIntoView({ block: "center" });
      const r = card.getBoundingClientRect();
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return el?.closest("a")?.getAttribute("href") === "/trendler/${longSlug}";
    })()`);
    expect(hit).toBe(true);
  }, 90_000);

  it("kaydırma okları her genişlikte yalnız gerçek taşmada görünür (ince adımlı tarama)", async () => {
    await open("/trendler", 390);
    const total = await page.evaluate<number>(
      "document.querySelector('[role=tablist]').scrollWidth",
    );
    const widths = [
      320,
      390,
      430,
      600,
      767,
      768,
      900,
      1023,
      1024,
      1280,
      1440,
      1920,
      // Sekmeler tam sığacakken ok yeri nedeniyle taşmış sayılma bölgesi (telefon düzeni).
      ...Array.from({ length: 16 }, (_, i) => Math.round(total) - 40 + i * 8),
      // Masaüstünde geçiş eşiği: genişleyerek ve daralarak (durum geçmişi oku takılı bırakabilir).
      ...Array.from({ length: 93 }, (_, i) => 1024 + i * 8),
      ...Array.from({ length: 93 }, (_, i) => 1760 - i * 8),
    ].filter((w) => w >= 320);
    const bad: unknown[] = [];
    for (const w of widths) {
      await page.setViewport({ width: w, height: 900 });
      await sleep(120);
      const r = await page.evaluate<{
        real: boolean;
        marked: boolean;
        end: string;
        start: string;
      }>(`(() => {
        const l = document.querySelector('[role=tablist]');
        const sc = l.parentElement;
        const vis = (d) => { const b = sc.querySelector('[data-dir=' + d + ']'); const c = getComputedStyle(b); return c.display !== "none" && c.visibility !== "hidden" ? "on" : "off"; };
        const cs = getComputedStyle(l);
        // Liste kabindan negatif kenar boşluğu kadar taşabilir (masaüstünde odak halkası payı).
        const avail = sc.clientWidth - (parseFloat(cs.marginInlineStart) || 0) - (parseFloat(cs.marginInlineEnd) || 0);
        return { real: l.scrollWidth > avail + 1, marked: sc.hasAttribute("data-overflow"), end: vis("end"), start: vis("start") };
      })()`);
      // Taşma yoksa hiçbir ok görünmez; taşma varsa (başta) sağ ok görünür, sol ok yok.
      if (r.real !== r.marked || (!r.real && (r.end === "on" || r.start === "on"))) {
        bad.push({ w, ...r });
      }
      if (r.real && (r.end !== "on" || r.start !== "off")) bad.push({ w, ...r, edge: true });
    }
    expect(bad).toEqual([]);
  }, 180_000);

  it("kaydırılmış listede sol ok belirir, uçta sağ ok kaybolur; ok düğmeleri adlıdır", async () => {
    await open("/trendler", 390);
    const names = await page.evaluate<string[]>(
      `[...document.querySelectorAll('[role=tablist]')[0].parentElement.querySelectorAll('button[data-dir]')].map((b) => b.getAttribute('aria-label'))`,
    );
    expect(names).toEqual(["Önceki kategorilere kaydır", "Sonraki kategorilere kaydır"]);
    await page.evaluate(
      "(() => { const l = document.querySelector('[role=tablist]'); l.scrollLeft = l.scrollWidth; })()",
    );
    await sleep(300);
    const s = await page.evaluate<{ start: string; end: string }>(`(() => {
      const sc = document.querySelector('[role=tablist]').parentElement;
      const v = (d) => getComputedStyle(sc.querySelector('[data-dir=' + d + ']')).visibility;
      return { start: v("start"), end: v("end") };
    })()`);
    expect(s).toEqual({ start: "visible", end: "hidden" });
  }, 60_000);

  for (const width of [390, 1440]) {
    it(`detaydan geri: sekme, kaydırma konumu ve 'Tüm koleksiyonlar' durumu korunur (${width} px)`, async () => {
      await open("/trendler", width);
      // 3. sekme + "Tüm koleksiyonlar" açık + oraya kaydır.
      await realClick("[role=tab]:nth-of-type(3)");
      await sleep(200);
      await realClick("details summary");
      await sleep(300);
      await page.evaluate(`(() => {
        const a = document.querySelectorAll('#trend-all article a')[7];
        a.closest('article').scrollIntoView({ block: "center" });
      })()`);
      await sleep(600); // kaydırma durulunca konum geçmiş kaydına yazılır
      const before = await page.evaluate<{
        y: number;
        tab: string;
        open: boolean;
        href: string;
      }>(`({
        y: Math.round(scrollY),
        tab: document.querySelector('[role=tab][aria-selected=true]').textContent,
        open: document.querySelector('details').open,
        href: document.querySelectorAll('#trend-all article a')[7].getAttribute('href'),
      })`);
      expect(before.y).toBeGreaterThan(800);
      await realClick("#trend-all li:nth-child(8) article");
      await until(`location.pathname === ${JSON.stringify(before.href)}`);
      await until("document.querySelector('h1')");
      await page.evaluate("history.back()");
      await until(`location.pathname === "/trendler" && document.querySelector('[role=tab]')`);
      await sleep(1200);
      const after = await page.evaluate<{ y: number; tab: string; open: boolean }>(`({
        y: Math.round(scrollY),
        tab: document.querySelector('[role=tab][aria-selected=true]').textContent,
        open: document.querySelector('details').open,
      })`);
      expect({ before, after }).toMatchObject({
        after: { tab: before.tab, open: true, y: expect.closeTo(before.y, -1) },
      });
      expect(after.tab).toBe(before.tab);
      expect(after.open).toBe(true);
      expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(2);
      await shot(`geri-donus-${width}`);
    }, 90_000);
  }

  it("geri dönüş yeni ziyareti etkilemez: yeni açılışta ilk sekme, kapalı bölüm, sayfa başı", async () => {
    await open("/trendler", 390);
    expect(
      await page.evaluate<{ y: number; tab: string; open: boolean }>(`({
        y: Math.round(scrollY),
        tab: document.querySelector('[role=tab][aria-selected=true]').textContent,
        open: document.querySelector('details').open,
      })`),
    ).toMatchObject({ y: 0, open: false });
  }, 60_000);

  for (const width of [390, 768, 1024, 1440]) {
    it(`yükleme CLS'i ≤ 0,1 (${width} px)`, async () => {
      await page.setViewport({ width, height: 900 });
      await page.goto("about:blank");
      await page.evaluate(`window.__cls = 0`);
      await page.goto(`${BASE}/trendler`);
      await until("!document.querySelector('[aria-busy=true]') && document.querySelector('h1')");
      await sleep(1500);
      const cls = await page.evaluate<number>(`new Promise((resolve) => {
        let v = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) if (!e.hadRecentInput) v += e.value;
        }).observe({ type: "layout-shift", buffered: true });
        setTimeout(() => resolve(v), 300);
      })`);
      console.info(`CLS ${width}px: ${cls.toFixed(4)}`);
      expect(cls).toBeLessThanOrEqual(0.1);
    }, 60_000);
  }
});
