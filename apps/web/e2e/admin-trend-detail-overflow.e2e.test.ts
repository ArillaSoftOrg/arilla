/**
 * Yönetim trend ayrıntısı: dar ekranda yatay taşma yok (issue #738). Çalışan bir `next start`'a gerçek
 * başsız Chrome (CDP). Taslak, ürünsüz trend: "Yayına uygunluk" rozeti en uzun halinde ("Eşik altı: N ürün
 * daha gerekli") kartın dışına taşıyordu.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3312 DATABASE_URL_OWNER=<yerel> SESSION_SECRET=<sunucuyla aynı> \
 *     pnpm --filter @arilla/web test:e2e admin-trend-detail-overflow
 */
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
const TAG = `tov${Date.now().toString(36)}`;
const WIDTHS = [320, 360, 390, 430, 768, 1440] as const;

const db = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
let browser: Browser | undefined;
let page: CdpPage;
let adminId = 0;
let trendId = 0;

beforeAll(async () => {
  if (!CHROME) return;
  const user = await db.query(
    "INSERT INTO app_user (email, role) VALUES ($1, 'admin') RETURNING id",
    [`${TAG}-admin@test.local`],
  );
  adminId = Number(user.rows[0].id);
  const token = generateRawToken();
  await db.query(
    "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '2 hours')",
    [adminId, hashToken(token)],
  );
  const trend = await db.query(
    `INSERT INTO trend (slug, title, description, category, status, sort_order)
     VALUES ($1, 'Taşma trendi', 'Taşma açıklaması', 'genel', 'draft', 2000000000) RETURNING id`,
    [`${TAG}-trend`],
  );
  trendId = Number(trend.rows[0].id);
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.setCookie(BASE, "session", token);
  await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
}, 60_000);

afterAll(async () => {
  await browser?.close();
  if (!CHROME) return;
  await db.query("DELETE FROM trend WHERE slug = $1", [`${TAG}-trend`]);
  await db.query("DELETE FROM app_user WHERE id = $1", [adminId]);
  await db.end();
});

/** Belge taşması ve taşan en dış öğeler (kök neden için); rozetler kendi kutusunun içinde mi. */
const PROBE = `(() => {
  const vw = document.documentElement.clientWidth;
  const offenders = [];
  for (const el of document.querySelectorAll("main *")) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > vw + 0.5) {
      offenders.push(el.tagName.toLowerCase() + "." + String(el.className).split(" ")[0] + " «" + (el.textContent || "").trim().slice(0, 30) + "» +" + Math.round(r.right - vw));
    }
  }
  const badge = [...document.querySelectorAll("dd > span")].find((el) => (el.textContent || "").includes("ürün daha gerekli"));
  const box = badge?.parentElement?.getBoundingClientRect();
  const b = badge?.getBoundingClientRect();
  return {
    overflow: document.documentElement.scrollWidth - vw,
    offenders: offenders.slice(0, 4),
    badgeFound: !!badge,
    badgeInsideCell: !!b && !!box && b.right <= box.right + 0.5 && b.left >= box.left - 0.5,
    badgeLines: badge ? Math.round(b.height / 20) : 0,
  };
})()`;

interface Probe {
  overflow: number;
  offenders: string[];
  badgeFound: boolean;
  badgeInsideCell: boolean;
  badgeLines: number;
}

describe.skipIf(!CHROME)("yönetim trend ayrıntısı - yatay taşma yok (issue #738)", () => {
  for (const scheme of ["light", "dark"] as const) {
    for (const width of WIDTHS) {
      it(`${scheme} ${width}px: belge yatay taşmaz, rozet hücresinin içinde kalır`, async () => {
        await page.setColorScheme(scheme);
        await page.setViewport({ width, height: 800, touch: width < 1024 });
        await page.goto(`${BASE}/yonetim/trendler/${trendId}`);
        const probe = await page.evaluate<Probe>(PROBE);
        console.log(`[${scheme} ${width}px]`, JSON.stringify(probe));
        expect(probe.badgeFound).toBe(true);
        expect(probe.offenders).toEqual([]);
        expect(probe.overflow).toBeLessThanOrEqual(0);
        expect(probe.badgeInsideCell).toBe(true);
      });
    }
  }
});
