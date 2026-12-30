/**
 * Trend koleksiyon detay sayfası (editoryal yeniden tasarım) — gerçek başsız Chrome (CDP).
 * Sunucu ve test AYNI izole yerel DB'yi kullanmalı; sunucu `PRODUCT_ACCESS=open` ile açılır.
 * Görseller ağ katmanında sahte bir ana makineden (https://fake-media.test) karşılanır; dışarı çıkış yok.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3412 E2E_SHOT_DIR=/yol [E2E_PHASE=before] \
 *     pnpm --filter @arilla/web test:e2e trend-detail-ui
 *
 * `E2E_PHASE=before` yalnız ekran görüntüsü alır (eski tasarım karşılaştırması); aksi halde düzen
 * ölçümleri (taşma, sütun sayısı, oranlar, CLS, kırpma) de doğrulanır.
 * GERÇEK GÖRSEL KİPİ (yalnız görsel kabul; isteğe bağlı, DB'ye yalnız testin kendi etiketli satırları yazılır):
 *   E2E_REAL_TSV=<products.tsv> E2E_REAL_IMAGES=<görsel adresleri, satır satır> [E2E_COVER_URL=<R2 kapak adresi>]
 *   Başlık/marka/fiyat/mağaza sayısı denetim dosyasından, görseller herkese açık marka görselleridir (ağdan yüklenir).
 * Kapsam: 375/768/1440 px x açık/koyu x özel kapaklı + otomatik kolajlı koleksiyon.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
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

// sharp yalnız packages/core bağımlılığıdır; web paketine yeni bağımlılık eklenmez.
const sharp = createRequire(new URL("../../../packages/core/package.json", import.meta.url))(
  "sharp",
) as typeof import("../../../packages/core/node_modules/sharp").default;

const REAL_TSV = process.env.E2E_REAL_TSV;
const REAL_IMAGES = process.env.E2E_REAL_IMAGES;
const REAL_COVER_URL = process.env.E2E_COVER_URL;
const REAL = Boolean(REAL_TSV && REAL_IMAGES);

const BASE = requireLocal("E2E_BASE_URL").replace(/\/+$/, "");
const PHASE = process.env.E2E_PHASE === "before" ? "before" : "after";
const CHROME = findChrome();
const SHOTS = process.env.E2E_SHOT_DIR;
const TAG = `td${Date.now().toString(36)}`;
const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await owner.query(text, params)).rows as T[];
const consent = encodeURIComponent(serializeConsent(rejectAll()));

const HEX = "0123456789abcdef0123456789abcdef";
const COVER_KEY = `trends/t1/${HEX}.webp`;
const COVER_URL = `https://fake-media.test/${COVER_KEY}`;

let browser: Browser;
let page: CdpPage;
const ids: Record<string, number> = {};
const slugOf = (key: string) => `${TAG}-${key}`;

/** Ürün fotoğrafı benzeri: beyaz zemin, ürün gövdesi, kenara yakın küçük metin (kırpılırsa kaybolur). */
async function productImage(i: number): Promise<Buffer> {
  const shapes = [
    { w: 800, h: 1000 },
    { w: 1000, h: 700 },
    { w: 900, h: 900 },
    { w: 700, h: 1000 },
  ];
  const { w, h } = shapes[i % shapes.length] as { w: number; h: number };
  const hue = (i * 47) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <rect width="100%" height="100%" fill="#fff"/>
    <rect x="${w * 0.2}" y="${h * 0.18}" width="${w * 0.6}" height="${h * 0.64}" rx="24" fill="hsl(${hue} 55% 55%)"/>
    <text x="12" y="${h - 14}" font-size="28" font-family="sans-serif" fill="#111">%50 INDIRIM · 100 ml</text>
    <text x="${w - 12}" y="36" font-size="28" text-anchor="end" font-family="sans-serif" fill="#111">YENI</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer();
}
let coverMaster: Buffer;
async function resolveFake(url: string) {
  const path = new URL(url).pathname.slice(1);
  if (path.startsWith("trends/")) {
    const m = /-(\d+)\.webp$/.exec(path);
    const buf = m
      ? await sharp(coverMaster)
          .resize({ width: Number(m[1]) })
          .webp()
          .toBuffer()
      : coverMaster;
    return { body: buf, type: "image/webp" };
  }
  const n = /\/p(\d+)\.jpg$/.exec(path);
  if (n) return { body: await productImage(Number(n[1])), type: "image/jpeg" };
  return null;
}

async function until(p: CdpPage, expression: string, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await p.evaluate<boolean>(`Boolean(${expression})`)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`zaman aşımı: ${expression.slice(0, 140)}`);
}
async function shot(name: string, full = true) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(
    join(SHOTS, `${PHASE}-${name}.png`),
    Buffer.from(await page.screenshot(full), "base64"),
  );
}
/** Sayfadaki tüm görsellerin yüklenmesini ve yatay taşma olmadığını bekler. */
async function settle() {
  // Lazy görseller yüklensin: sayfa sonuna kaydır, başa dön.
  await page.evaluate(
    `(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); })()`,
  );
  await until(page, `[...document.images].every((i) => i.complete)`, REAL ? 25_000 : 5_000).catch(
    () => {},
  );
  // Yalnız görünür/eager görseller beklenir (ekran dışı lazy görseller yüklenmeyebilir).
  await until(
    page,
    `[...document.images].filter((i) => i.loading !== "lazy").every((i) => i.complete)`,
    6_000,
  ).catch(() => {});
  await new Promise((r) => setTimeout(r, 400));
}

const PRODUCTS = [
  ["Aurelia", "Kadın Kumaş Pantolon Yüksek Bel Geniş Paça Rahat Kesim Siyah", 129900, 3],
  ["Nord & Co", "Oversize Triko Hırka", 89900, 1],
  [null, "Deri Görünümlü Omuz Çantası Kapaklı Zincir Askılı", 59900, 5],
  ["Maison Lune", "Hyaluronik Asit Nemlendirici Yüz Kremi 50 ml", 24990, 2],
  ["Kora", "Mat Likit Ruj 6 ml", 14990, 4],
  ["Bellis", "Pamuklu Nevresim Takımı Çift Kişilik", 119900, 1],
  ["Aurelia", "Keten Gömlek", 74900, 2],
  ["Tarçın", "Seramik Kahve Fincanı 2'li Set", 34990, 3],
] as const;

beforeAll(async () => {
  if (!CHROME) return;
  coverMaster = await sharp({
    create: { width: 1536, height: 1024, channels: 3, background: "#d9c7a8" },
  })
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="1024"><circle cx="460" cy="420" r="230" fill="#b4533c"/><rect x="820" y="180" width="520" height="640" rx="30" fill="#2f4858"/><text x="60" y="980" font-size="40" font-family="sans-serif" fill="#fff">kapak</text></svg>`,
        ),
      },
    ])
    .webp()
    .toBuffer();
  const productIds: number[] = [];
  for (let i = 0; i < PRODUCTS.length; i++) {
    const [brand, title, price, offers] = PRODUCTS[i] as (typeof PRODUCTS)[number];
    let brandId: number | null = null;
    if (brand) {
      const b = await q<{ id: string }>(
        `INSERT INTO brand (slug, name, name_norm) VALUES ($1,$2,$3) ON CONFLICT (slug) DO UPDATE SET name = excluded.name RETURNING id`,
        [`${TAG}-b${i}`, brand, brand.toLowerCase()],
      );
      brandId = Number(b[0]?.id);
    }
    const p = await q<{ id: string }>(
      `INSERT INTO product (slug, title, brand_id, primary_image_url, min_price, in_stock_count, offer_count)
       VALUES ($1,$2,$3,$4,$5,1,$6) RETURNING id`,
      [`${TAG}-p${i}`, title, brandId, `https://fake-media.test/p/p${i}.jpg`, price, offers],
    );
    productIds.push(Number(p[0]?.id));
  }
  const mk = async (
    key: string,
    category: string,
    title: string,
    description: string,
    opts: { cover?: boolean; count?: number; productIds?: number[] } = {},
  ) => {
    const t = await q<{ id: string }>(
      `INSERT INTO trend (slug, title, description, category, status, trend_type, curation, sort_order,
                          hero_image_url, hero_media_key, hero_media_width, hero_focal_x, hero_focal_y, hero_source_kind, hero_ai_provider, hero_ai_model)
       VALUES ($1,$2,$3,$4,'published','evergreen','manual',$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [
        slugOf(key),
        title,
        description,
        category,
        9000 + Object.keys(ids).length,
        opts.cover ? (REAL && REAL_COVER_URL ? REAL_COVER_URL : COVER_URL) : null,
        opts.cover
          ? REAL && REAL_COVER_URL
            ? new URL(REAL_COVER_URL).pathname.slice(1)
            : COVER_KEY
          : null,
        opts.cover ? (REAL && REAL_COVER_URL ? null : 1536) : null,
        opts.cover ? 0.3 : null,
        opts.cover ? 0.4 : null,
        opts.cover ? "ai_generated" : null,
        opts.cover ? "test" : null,
        opts.cover ? "test" : null,
      ],
    );
    ids[key] = Number(t[0]?.id);
    for (const [order, productId] of (
      opts.productIds ?? productIds.slice(0, opts.count ?? 8)
    ).entries()) {
      await q("INSERT INTO trend_product (trend_id, product_id, sort_order) VALUES ($1,$2,$3)", [
        ids[key],
        productId,
        order,
      ]);
    }
  };
  if (REAL) {
    // Denetim dosyasındaki gerçek başlık/marka/fiyat; görseller herkese açık marka görselleri.
    const images = readFileSync(REAL_IMAGES as string, "utf8")
      .split("\n")
      .filter(Boolean);
    const rows = readFileSync(REAL_TSV as string, "utf8")
      .split("\n")
      .slice(1)
      .filter(Boolean)
      .map((line) => line.split("\t"));
    const made = new Map<string, number>();
    const productsOf = async (slug: string) => {
      const out: number[] = [];
      for (const r of rows.filter((x) => x[1] === slug && x[5] === "published")) {
        const key = r[4] as string;
        if (!made.has(key)) {
          const brand = r[6] && r[6] !== "-" ? (r[6] as string) : null;
          let brandId: number | null = null;
          if (brand) {
            const b = await q<{ id: string }>(
              `INSERT INTO brand (slug, name, name_norm) VALUES ($1,$2,$3) ON CONFLICT (slug) DO UPDATE SET name = excluded.name RETURNING id`,
              [`${TAG}-rb${key}`, brand, brand.toLowerCase()],
            );
            brandId = Number(b[0]?.id);
          }
          const p = await q<{ id: string }>(
            `INSERT INTO product (slug, title, brand_id, primary_image_url, min_price, in_stock_count, offer_count)
             VALUES ($1,$2,$3,$4,$5,1,$6) RETURNING id`,
            [
              `${TAG}-rp${key}`,
              r[7],
              brandId,
              images[Number(key) % images.length],
              Number(r[9]),
              Math.max(1, Number(r[11])),
            ],
          );
          made.set(key, Number(p[0]?.id));
        }
        out.push(made.get(key) as number);
      }
      return out;
    };
    const collections: [string, string, string, string, string, boolean][] = [
      [
        "kapakli",
        "kuru-ciltlere-son",
        "guzellik",
        "Kuru Ciltlere Son",
        "Kuru ve hassas ciltler için nemlendirici ve bakım seçkisi.",
        true,
      ],
      [
        "kolajli",
        "her-gun-giyilecekler",
        "moda",
        "Her Gün Giyilecekler",
        "Mevsimden bağımsız, her gün işe yarayan parçalar.",
        false,
      ],
      ["moda2", "bol-paca-sezonu", "moda", "Bol Paça Sezonu", "Rahat kesimler geri döndü.", false],
      [
        "moda3",
        "az-parcayla-cok-kombin",
        "moda",
        "Az Parçayla Çok Kombin",
        "Kapsül dolap için temel parçalar.",
        false,
      ],
      ["moda4", "kot-her-yerde", "moda", "Kot Her Yerde", "Kotun her haline yeni bakış.", false],
      [
        "guzellik1",
        "cam-gibi-bir-cilt",
        "guzellik",
        "Cam Gibi Bir Cilt",
        "Parlak ve dengeli görünüm için seçkiler.",
        false,
      ],
      [
        "ev1",
        "kucuk-eve-buyuk-fikirler",
        "ev-yasam",
        "Küçük Eve Büyük Fikirler",
        "Az alanı verimli kullanan ürünler.",
        false,
      ],
    ];
    for (const [key, slug, category, title, description, cover] of collections) {
      await mk(key, category, title, description, { cover, productIds: await productsOf(slug) });
    }
  } else {
    await mk(
      "kapakli",
      "moda",
      "Ofiste Zarif Kalmanın Yolları",
      "Tek bir pantolonla başlayan, haftanın her gününe uyan sade ve rahat bir ofis dolabı.",
      { cover: true },
    );
    await mk(
      "kolajli",
      "moda",
      "Kış Gelmeden Dolabı Hazırla",
      "Kat kat giyinmeyi kolaylaştıran parçalar.",
    );
    await mk("moda2", "moda", "Bol Paça Sezonu", "Rahat kesimler geri döndü.", { count: 5 });
    await mk("moda3", "moda", "Az Parçayla Çok Kombin", "Kapsül dolap için temel parçalar.", {
      count: 6,
    });
    await mk("moda4", "moda", "Her Gün Giyilecekler", "Mevsimden bağımsız parçalar.", { count: 4 });
    await mk("guzellik1", "guzellik", "Kuru Ciltlere Son", "Nemlendirici ve bakım seçkisi.", {
      count: 4,
    });
    await mk("ev1", "ev-yasam", "Evi Daha Pahalı Gösteren Şeyler", "Küçük dokunuşlar.", {
      count: 4,
    });
  }
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.setCookie(BASE, "session", "");
  await page.setCookie(BASE, "cookie_consent", consent);
  // CLS: yerleşim kayması puanı; kapak/ürün görselleri en-boy kutusunda, görsel gelince kayma olmamalı.
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });`,
  });
  await page.serveHost("fake-media.test", (url) => {
    // Çözümleyici eşzamanlı; görsel üretimi önbelleğe alınır.
    return cache.get(url) ?? null;
  });
}, 120_000);

const cache = new Map<string, { body: Buffer; type: string }>();
async function warm(urls: string[]) {
  for (const u of urls)
    if (!cache.has(u)) {
      const hit = await resolveFake(u);
      if (hit) cache.set(u, hit);
    }
}

afterAll(async () => {
  await browser?.close();
  if (CHROME) {
    await q("DELETE FROM trend WHERE slug LIKE $1", [`${TAG}-%`]);
    await q("DELETE FROM product WHERE slug LIKE $1", [`${TAG}-%`]);
    await q("DELETE FROM brand WHERE slug LIKE $1", [`${TAG}-%`]);
  }
  await owner.end();
});

const SIZES = [
  [375, 812],
  [768, 1024],
  [1440, 900],
] as const;

const run = CHROME ? describe : describe.skip;
run(`trend detay sayfası (${PHASE})`, () => {
  beforeAll(async () => {
    await warm([
      COVER_URL,
      COVER_URL.replace(".webp", "-480.webp"),
      COVER_URL.replace(".webp", "-960.webp"),
      ...PRODUCTS.map((_, i) => `https://fake-media.test/p/p${i}.jpg`),
    ]);
  });

  for (const scheme of ["light", "dark"] as const) {
    for (const [width, height] of SIZES) {
      for (const key of ["kapakli", "kolajli"]) {
        it(`${key} ${width}px ${scheme}`, async () => {
          await page.setViewport({ width, height });
          await page.setColorScheme(scheme);
          await page.goto(`${BASE}/trendler/${slugOf(key)}`);
          await until(page, `document.querySelector("h1")`);
          await settle();
          await shot(`${key}-${width}-${scheme}`);
          if (PHASE === "before") return;
          const m = await page.evaluate<{
            overflow: number;
            cols: number;
            ratio: number;
            h1Top: number;
            tileRatios: number[];
            fits: string[];
            related: string[];
            relatedBeforeFooter: boolean;
            h1Font: string;
            h1Style: string;
            sectionFont: string;
            cls: number;
            misaligned: number;
          }>(`(() => {
            const grid = document.querySelector("[data-testid=trend-products]");
            const cols = new Set([...grid.children].map((c) => Math.round(c.getBoundingClientRect().left))).size;
            const cover = document.querySelector("[data-testid=trend-cover]").getBoundingClientRect();
            const tiles = [...grid.querySelectorAll("a > span:first-child")];
            const rel = [...(document.querySelector("#trend-devam-baslik")?.closest("section")?.querySelectorAll("ul a") ?? [])];
            const footer = document.querySelector("footer");
            const section = document.querySelector("#trend-devam-baslik").closest("section");
            return {
              overflow: document.documentElement.scrollWidth - window.innerWidth,
              cols,
              ratio: cover.width / cover.height,
              h1Top: document.querySelector("h1").getBoundingClientRect().top,
              tileRatios: tiles.map((t) => { const r = t.getBoundingClientRect(); return Math.round((r.width / r.height) * 100) / 100; }),
              fits: [...grid.querySelectorAll("img")].map((i) => getComputedStyle(i).objectFit),
              related: rel.map((a) => a.getAttribute("href")),
              relatedBeforeFooter: !footer || section.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top + 1,
              h1Font: getComputedStyle(document.querySelector("h1")).fontFamily,
              h1Style: getComputedStyle(document.querySelector("h1")).fontStyle,
              sectionFont: getComputedStyle(document.querySelector("#trend-urunler-baslik")).fontFamily,
              cls: window.__cls ?? 0,
              // Ayni satirdaki kartlarda baslik/fiyat/magaza satirlari ayni yukseklikte olmali (markasiz urun dahil).
              misaligned: (() => {
                const rows = new Map();
                for (const li of grid.children) {
                  const top = Math.round(li.getBoundingClientRect().top);
                  const spans = li.querySelectorAll("a > span:last-child > span");
                  const ys = [...spans].map((e) => Math.round(e.getBoundingClientRect().top - li.getBoundingClientRect().top));
                  const prev = rows.get(top);
                  if (!prev) rows.set(top, ys);
                  else if (prev.slice(0, 3).join() !== ys.slice(0, 3).join()) rows.set(top, [...prev, "x"]);
                }
                return [...rows.values()].filter((v) => v.includes("x")).length;
              })(),
            };
          })()`);
          expect(m.overflow, "yatay taşma").toBeLessThanOrEqual(0);
          expect(m.cols).toBe(width >= 1024 ? 4 : width >= 640 ? 3 : 2);
          expect(Math.abs(m.ratio - 1.5), "kapak 3:2").toBeLessThan(0.03);
          expect(m.h1Top, "başlık çok aşağıda").toBeLessThan(width >= 768 ? 330 : 700);
          expect(new Set(m.tileRatios).size, "görsel alanı tutarlı").toBe(1);
          expect(
            m.fits.every((f) => f === "contain"),
            "ürün görseli kırpılmaz",
          ).toBe(true);
          expect(m.misaligned, "satır hizası (marka/başlık/fiyat)").toBe(0);
          // Koleksiyon başlığı sans ve italik değil; italik serif yalnız ana bölüm başlığında kalır.
          expect(m.h1Font).not.toContain("Instrument Serif");
          expect(m.h1Style).toBe("normal");
          expect(m.sectionFont).toContain("Instrument Serif");
          expect(m.related.length).toBeGreaterThanOrEqual(3);
          expect(m.related.length).toBeLessThanOrEqual(4);
          expect(m.related).not.toContain(`/trendler/${slugOf(key)}`);
          expect(new Set(m.related).size).toBe(m.related.length);
          expect(m.relatedBeforeFooter).toBe(true);
          expect(m.cls, "CLS").toBeLessThan(0.1);
        });
      }
    }
  }
});
