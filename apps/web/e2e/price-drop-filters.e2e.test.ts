/**
 * Fiyatı Düşenler uygulanmış süzgeç göstergesi (karar 0384) — gerçek başsız Chrome (CDP), gerçek
 * sunucu, izole yerel DB (DATABASE_URL_OWNER).
 *
 *   E2E_BASE_URL=http://127.0.0.1:3421 E2E_SHOT_DIR=/yol pnpm --filter @arilla/web test:e2e price-drop-filters
 */
import { mkdirSync, writeFileSync } from "node:fs";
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

const BASE = requireLocal("E2E_BASE_URL").replace(/\/+$/, "");
const CHROME = findChrome();
const SHOTS = process.env.E2E_SHOT_DIR;
const TAG = `pdf${Date.now().toString(36)}`;
const PATH = "/fiyati-dusenler/elektronik";

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const insert = async (text: string, params: unknown[]) =>
  Number((await owner.query(`${text} RETURNING id`, params)).rows[0].id);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let browser: Browser;
let page: CdpPage;
const ids = { merchant: 0, brand: 0, products: [] as number[] };

async function open(path: string) {
  await page.goto(`${BASE}${path}`);
  const end = Date.now() + 15_000;
  // React bağlandı: taslak izleme çalışıyor.
  while (
    !(await page.evaluate<boolean>(
      `Object.keys(document.querySelector("form") ?? {}).some((k) => k.startsWith("__reactProps"))`,
    ))
  ) {
    if (Date.now() > end) throw new Error("form bağlanmadı");
    await sleep(100);
  }
}

type Look = { bg: string; ink: string; weight: string };
const look = (selector: string) =>
  page.evaluate<Look>(`(() => {
    const s = getComputedStyle(document.querySelector(${JSON.stringify(selector)}));
    return { bg: s.backgroundColor, ink: s.color, weight: s.fontWeight };
  })()`);
const control = (name: string) => `form [name=${name}]`;
const NAMES = ["marka", "magaza", "en_az", "en_cok", "dusus", "sirala"];
const selectedNames = async (bg: string) => {
  const names: string[] = [];
  for (const name of NAMES) if ((await look(control(name))).bg === bg) names.push(name);
  return names;
};
const edit = (name: string, value: string) =>
  page.evaluate(`(() => {
    const el = document.querySelector('form [name=${name}]');
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);

beforeAll(async () => {
  if (!CHROME) return;
  ids.merchant = await insert(
    `INSERT INTO merchant (slug, name, domain, source_type, is_active)
     VALUES ($1::text, $1::text, $1::text || '.invalid', 'user_discovered', TRUE)`,
    [TAG],
  );
  ids.brand = await insert("INSERT INTO brand (slug, name, name_norm) VALUES ($1,$1,$1)", [TAG]);
  for (let i = 0; i < 4; i++) {
    const product = await insert(
      `INSERT INTO product (slug, title, brand_id, publication_state)
       VALUES ($1::text, $2, $3, 'published')`,
      [`${TAG}-${i}`, `Deneme kulaklık ${i + 1}`, ids.brand],
    );
    ids.products.push(product);
    const offer = await insert(
      `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, currency)
       VALUES ($1, $2, $3, 'https://example.invalid/x', $3, 80000, 'TRY')`,
      [ids.merchant, product, `${TAG}-${i}`],
    );
    await owner.query(
      `INSERT INTO price_drop (offer_id, product_id, merchant_id, brand_id, category_key, currency,
          current_price, reference_price, savings, drop_bp, method, dropped_at, verified_at, spark,
          computed_at)
       VALUES ($1, $2, $3, $4, 'elektronik', 'TRY', 80000, 100000, 20000, 2000, 'previous',
          now() - interval '2 hours', now() - interval '1 hour',
          '[["2026-12-20", 100000], ["2026-12-30", 80000]]', now())`,
      [offer, product, ids.merchant, ids.brand],
    );
  }
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await owner.query("DELETE FROM offer WHERE merchant_id = $1", [ids.merchant]);
  await owner.query("DELETE FROM product WHERE id = ANY($1)", [ids.products]);
  await owner.query("DELETE FROM brand WHERE id = $1", [ids.brand]);
  await owner.query("DELETE FROM merchant WHERE id = $1", [ids.merchant]);
  await owner.end();
});

const THEMES = [
  { scheme: "light", bg: "rgb(235, 252, 197)", ink: "rgb(16, 16, 16)" },
  { scheme: "dark", bg: "rgb(37, 47, 25)", ink: "rgb(181, 245, 34)" },
] as const;
const VIEWPORTS = [
  { width: 320, height: 800, touch: true },
  { width: 390, height: 844, touch: true },
  { width: 1440, height: 900, touch: false },
];

describe.skipIf(!CHROME)("price drop applied filter indicators", () => {
  for (const theme of THEMES) {
    for (const viewport of VIEWPORTS) {
      it(`${theme.scheme} ${viewport.width}px`, async () => {
        await page.setViewport(viewport);
        await page.setColorScheme(theme.scheme);

        await open(PATH);
        expect(await selectedNames(theme.bg)).toEqual([]);
        const neutral = await look(control("en_cok"));
        const button = await look("form button[type=submit]");

        const query = `marka=${ids.brand}&magaza=${ids.merchant}&en_az=100&dusus=15&sirala=tasarruf`;
        await open(`${PATH}?${query}`);
        const applied = ["marka", "magaza", "en_az", "dusus", "sirala"];
        expect(await selectedNames(theme.bg)).toEqual(applied);
        expect(await look(control("marka"))).toEqual({
          bg: theme.bg,
          ink: theme.ink,
          weight: "600",
        });
        expect(await look(control("en_cok"))).toEqual(neutral);
        expect(await look("form button[type=submit]")).toEqual(button);
        expect(
          await page.evaluate<boolean>(
            "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
          ),
        ).toBe(true);
        if (SHOTS) {
          mkdirSync(SHOTS, { recursive: true });
          const png = Buffer.from(await page.screenshot(), "base64");
          writeFileSync(join(SHOTS, `${theme.scheme}-${viewport.width}-applied.png`), png);
        }

        // Taslak: uygulanmış alan değişince ve boş alana yazılınca nötr.
        await edit("en_az", "150");
        await edit("sirala", "yeni");
        await edit("en_cok", "900");
        expect(await selectedNames(theme.bg)).toEqual(["marka", "magaza", "dusus"]);
        expect(await look(control("en_cok"))).toEqual(neutral);
        if (SHOTS) {
          const png = Buffer.from(await page.screenshot(), "base64");
          writeFileSync(join(SHOTS, `${theme.scheme}-${viewport.width}-draft.png`), png);
        }
        await edit("en_az", "100");
        await edit("sirala", "tasarruf");
        expect(await selectedNames(theme.bg)).toEqual(applied);
      });
    }
  }

  it("does not mark a value the list does not offer", async () => {
    await page.setColorScheme("light");
    await open(`${PATH}?marka=999999999&dusus=20&sirala=dusus`);
    expect(await selectedNames(THEMES[0].bg)).toEqual([]);
  });

  it("marks the applied values after a real submit and history return", async () => {
    await page.setColorScheme("light");
    await open(PATH);
    await edit("en_az", "100");
    expect(await selectedNames(THEMES[0].bg)).toEqual([]);
    await page.click("form button[type=submit]");
    await sleep(2000);
    expect(await selectedNames(THEMES[0].bg)).toEqual(["en_az"]);

    await edit("en_az", "150");
    await page.evaluate(`location.assign("/fiyati-dusenler")`);
    await sleep(2000);
    await page.evaluate("history.back()");
    await sleep(2000);
    const state = await page.evaluate<{ value: string; draft: boolean }>(
      `(() => { const el = document.querySelector('form [name=en_az]');
        return { value: el.value, draft: el.hasAttribute("data-draft") }; })()`,
    );
    expect(state.draft).toBe(state.value !== "100");
  });
});
