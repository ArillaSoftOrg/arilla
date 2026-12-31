/**
 * Boş, hata, yavaş bağlantı, JavaScript'siz ürün sayfası ve bulunamayan ürün durumları (karar 0393) — gerçek başsız Chrome (CDP),
 * gerçek sunucu, izole yerel DB. Yavaşlık tablo kilidiyle, hata tablo adının geçici değişmesiyle
 * üretilir; bu yüzden yalnız atılabilir bir veritabanında çalıştır.
 *
 *   PRODUCT_ACCESS=open E2E_BASE_URL=http://127.0.0.1:3433 E2E_SHOT_DIR=/yol \
 *     pnpm --filter @arilla/web test:e2e view-states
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
const TAG = `vst${Date.now().toString(36)}`;

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const insert = async (text: string, params: unknown[]) =>
  Number((await owner.query(`${text} RETURNING id`, params)).rows[0].id);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let browser: Browser;
let page: CdpPage;
let token = "";
const ids = { user: 0, emptyUser: 0, merchant: 0, product: 0, offer: 0 };
let emptyToken = "";

const VIEWPORTS = [
  { width: 320, height: 800, touch: true },
  { width: 390, height: 844, touch: true },
  { width: 1440, height: 900, touch: false },
];
const SCHEMES = ["light", "dark"] as const;

async function until(expression: string, label: string, ms = 15_000) {
  const end = Date.now() + ms;
  while (!(await page.evaluate<boolean>(expression).catch(() => false))) {
    if (Date.now() > end) throw new Error(`beklenen durum gelmedi: ${label}`);
    await sleep(100);
  }
}

async function shot(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(), "base64"));
}

const noOverflow = () =>
  page.evaluate<boolean>(
    "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
  );

/** Altbilginin görünürlüğü ve sayfa kutusunun altıyla arasındaki boşluk. */
const footer = () =>
  page.evaluate<{ visible: boolean; gap: number; minHeight: string }>(`(() => {
    const foot = document.querySelector("footer");
    const box = document.querySelector("main h1")?.closest('[class*="page"]');
    return {
      visible: !!foot && getComputedStyle(foot).visibility === "visible",
      gap: foot && box ? foot.getBoundingClientRect().top - box.getBoundingClientRect().bottom : -1,
      minHeight: box ? getComputedStyle(box).minHeight : "",
    };
  })()`);

/** Yükleme boyunca biriken toplam yerleşim kayması (kullanıcı girdisi yok). */
const layoutShift = () =>
  page.evaluate<number>(`new Promise((resolve) => {
    let total = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) total += e.value;
    }).observe({ type: "layout-shift", buffered: true });
    setTimeout(() => resolve(total), 300);
  })`);

const emptyState = () =>
  page.evaluate<{ title: string; actions: string[]; iconBg: string }>(`(() => {
    const icon = document.querySelector('main [class*="emptyState"] > [aria-hidden="true"]');
    const box = icon?.parentElement;
    return {
      title: box?.querySelector("h1,h2,h3,p")?.textContent ?? "",
      actions: [...(box?.querySelectorAll("a,button") ?? [])].map(
        (a) => a.textContent + " " + (a.getAttribute("href") ?? ""),
      ),
      iconBg: icon ? getComputedStyle(icon).backgroundColor : "",
    };
  })()`);

async function session(userId: number): Promise<string> {
  const raw = generateRawToken();
  await owner.query(
    "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '1 day')",
    [userId, hashToken(raw)],
  );
  return raw;
}

beforeAll(async () => {
  if (!CHROME) return;
  ids.user = await insert("INSERT INTO app_user (email, role) VALUES ($1,'user')", [
    `${TAG}@test.local`,
  ]);
  ids.emptyUser = await insert("INSERT INTO app_user (email, role) VALUES ($1,'user')", [
    `${TAG}-bos@test.local`,
  ]);
  token = await session(ids.user);
  emptyToken = await session(ids.emptyUser);
  ids.merchant = await insert(
    `INSERT INTO merchant (slug, name, domain, source_type, is_active)
     VALUES ($1::text, $1::text, $1::text || '.invalid', 'user_discovered', TRUE)`,
    [TAG],
  );
  ids.product = await insert(
    `INSERT INTO product (slug, title, publication_state)
     VALUES ($1::text, 'Deneme kablosuz kulak üstü kulaklık, uzun pil ömrü', 'published')`,
    [TAG],
  );
  ids.offer = await insert(
    `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, currency)
     VALUES ($1, $2, $3, 'https://example.invalid/x', $3, 80000, 'TRY')`,
    [ids.merchant, ids.product, TAG],
  );
  await owner.query("INSERT INTO saved_item (user_id, product_id) VALUES ($1,$2)", [
    ids.user,
    ids.product,
  ]);
  await owner.query("INSERT INTO alert (user_id, product_id, kind) VALUES ($1,$2,'any_drop')", [
    ids.user,
    ids.product,
  ]);
  await owner.query(
    "INSERT INTO product_view (user_id, session_id, product_id) VALUES ($1,'account',$2)",
    [ids.user, ids.product],
  );
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
}, 120_000);

afterAll(async () => {
  await browser?.close();
  for (const table of ["saved_item", "alert", "product_view", "session", "user_activity_event"]) {
    await owner.query(`DELETE FROM ${table} WHERE user_id = ANY($1)`, [[ids.user, ids.emptyUser]]);
  }
  await owner.query("DELETE FROM offer WHERE id = $1", [ids.offer]);
  await owner.query("DELETE FROM product WHERE id = $1", [ids.product]);
  await owner.query("DELETE FROM merchant WHERE id = $1", [ids.merchant]);
  await owner.query("DELETE FROM app_user WHERE id = ANY($1)", [[ids.user, ids.emptyUser]]);
  await owner.end();
});

describe.skipIf(!CHROME)("view states", () => {
  it("keeps real HTTP statuses", async () => {
    const status = async (path: string, cookie = "") =>
      (await fetch(`${BASE}${path}`, { redirect: "manual", headers: { cookie } })).status;
    expect(await status(`/urun/${TAG}-yok`)).toBe(404);
    expect(await status(`/urun/${TAG}`)).toBe(200);
    for (const path of ["/kaydettiklerim", "/alarmlar", "/gecmis"]) {
      expect(await status(path)).toBe(307);
      expect(await status(path, `session=${token}`)).toBe(200);
    }
  });

  it("serves the product page complete without JavaScript", async () => {
    const path = `/urun/${TAG}`;
    for (const agent of ["Mozilla/5.0", "Googlebot/2.1 (+http://www.google.com/bot.html)"]) {
      const response = await fetch(`${BASE}${path}`, { headers: { "user-agent": agent } });
      expect(response.status).toBe(200);
      const html = await response.text();
      // Akışta bekleyen ya da sonradan yerine taşınan parça yok.
      expect(html, agent).not.toMatch(/<template id="B:|<div hidden id="S:/);
      expect(html, agent).toMatch(/<title>[^<]*Deneme kablosuz/);
      expect(html, agent).toMatch(/<meta name="description" content="[^"]+/);
      const ld = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map(
        (m) => JSON.parse(m[1] ?? "null"),
      );
      const product = ld.find((entry) => entry?.["@type"] === "Product");
      expect(product?.name, agent).toContain("Deneme kablosuz");
      expect(JSON.stringify(product?.offers), agent).toContain("800");
    }

    await page.setViewport({ width: 390, height: 844, touch: true });
    await page.setColorScheme("light");
    await page.setCookie(BASE, "session", token);
    await page.send("Emulation.setScriptExecutionDisabled", { value: true });
    try {
      await page.goto(`${BASE}${path}`);
      const text = await page.evaluate<string>("document.body.innerText");
      expect(text).toContain("Deneme kablosuz");
      expect(text).toMatch(/800/);
      expect(text).toContain(TAG);
      expect(await page.evaluate<boolean>(`!!document.querySelector('a[href^="/git/"]')`)).toBe(
        true,
      );
      await shot("urun-js-kapali-light-390");
    } finally {
      await page.send("Emulation.setScriptExecutionDisabled", { value: false });
    }
  });

  for (const scheme of SCHEMES) {
    for (const viewport of VIEWPORTS) {
      const at = `${scheme}-${viewport.width}`;

      it(`empty states, ${at}`, async () => {
        await page.setViewport(viewport);
        await page.setColorScheme(scheme);
        await page.setCookie(BASE, "session", emptyToken);
        const cases = [
          ["gecmis", "/gecmis", ["Ürün ara /"]],
          ["alarmlar", "/alarmlar", ["Kaydettiklerine bak /kaydettiklerim"]],
          ["kaydettiklerim", "/kaydettiklerim", ["Keşfet /kesfet"]],
          ["arama", `/?q=${TAG}olmayanurun`, ["Keşfet’e göz at /kesfet"]],
        ] as const;
        for (const [name, path, actions] of cases) {
          await page.goto(`${BASE}${path}`);
          await until(
            `!!document.querySelector('main [class*="emptyState"] > [aria-hidden="true"]')`,
            `${name} boş durum`,
          );
          const state = await emptyState();
          expect(state.actions, name).toEqual([...actions]);
          expect(state.iconBg, name).toBe(
            scheme === "light" ? "rgb(235, 252, 197)" : "rgb(37, 47, 25)",
          );
          expect(await noOverflow(), name).toBe(true);
          if (name !== "arama") {
            // Yapay boşluk yok: ana içerik kendi yüksekliğinde, altbilgi hemen ardından.
            const { gap, minHeight } = await footer();
            expect(minHeight, name).toBe("0px");
            expect(gap, name).toBeLessThan(120);
          }
          await shot(`bos-${name}-${at}`);
        }
      });

      it(`slow connection keeps the layout, ${at}`, async () => {
        await page.setViewport(viewport);
        await page.setColorScheme(scheme);
        await page.setCookie(BASE, "session", token);
        const cases = [
          ["gecmis", "/gecmis", "product_view"],
          ["alarmlar", "/alarmlar", "alert"],
          ["kaydettiklerim", "/kaydettiklerim", "saved_item"],
          ["kesfet", "/kesfet", "discovery_slot"],
        ] as const;
        for (const [name, path, table] of cases) {
          await page.goto("about:blank");
          const lock = await owner.connect();
          try {
            await lock.query("BEGIN");
            await lock.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
            await page.send("Page.navigate", { url: `${BASE}${path}` });
            await until(`!!document.querySelector('main [aria-busy="true"]')`, `${name} iskelet`);
            await sleep(400);
            expect(await noOverflow(), name).toBe(true);
            if (name !== "kesfet") expect(await footer(), name).toMatchObject({ visible: false });
            await shot(`yukleniyor-${name}-${at}`);
          } finally {
            await lock.query("ROLLBACK");
            lock.release();
          }
          await until(
            `document.readyState === "complete" && !document.querySelector('main [aria-busy="true"]')`,
            `${name} içerik`,
          );
          await sleep(800);
          // Altbilgi yalnız yükleme sürerken gizli; yüklenince görünür ve içeriğe bitişik.
          expect(await footer(), name).toMatchObject({ visible: true });
          const shift = await layoutShift();
          console.log(`[cls] ${name} ${at} ${shift.toFixed(4)}`);
          expect(shift, `${name} CLS`).toBeLessThan(0.1);
        }
      });

      it(`error screens, ${at}`, async () => {
        await page.setViewport(viewport);
        await page.setColorScheme(scheme);
        await page.setCookie(BASE, "session", token);
        const cases = [
          ["genel", "/kaydettiklerim", "saved_item"],
          ["kesfet", "/kesfet", "discovery_slot"],
        ] as const;
        for (const [name, path, table] of cases) {
          await owner.query(`ALTER TABLE ${table} RENAME TO ${table}_off`);
          try {
            await page.goto(`${BASE}${path}`);
            await until(`/Bu sayfa şu an açılamadı/.test(document.body.innerText)`, `${name} hata`);
            const text = await page.evaluate<string>("document.body.innerText");
            expect(text, name).toContain("Tekrar dene");
            expect(text, name).not.toMatch(/relation|does not exist|SELECT|Error:|\bat \//);
            const nav = await page.evaluate<string[]>(
              `[...document.querySelectorAll("header a")].map((a) => a.getAttribute("href"))`,
            );
            for (const href of ["/", "/trendler", "/kesfet", "/fiyati-dusenler"]) {
              expect(nav, `${name} ${href}`).toContain(href);
            }
            expect(await noOverflow(), name).toBe(true);
            await shot(`hata-${name}-${at}`);
          } finally {
            await owner.query(`ALTER TABLE ${table}_off RENAME TO ${table}`);
          }
          // Tekrar dene: veri geri gelince aynı sayfada içerik çizilir.
          await page.evaluate(
            `[...document.querySelectorAll("button")].find((b) => b.textContent === "Tekrar dene").click()`,
          );
          await until(
            `!/Bu sayfa şu an açılamadı/.test(document.body.innerText)`,
            `${name} tekrar dene`,
          );
        }
      });
    }
  }
});
