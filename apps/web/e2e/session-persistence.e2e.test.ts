/**
 * Karar 0361: oturumun gerçek tarayıcıdaki ömrü. Aynı Chrome profili kapatılıp yeniden açılır;
 * uzun süreler veritabanındaki zamanlar kaydırılarak denetlenir.
 *
 *   E2E_BASE_URL=http://localhost:3399 pnpm --filter @arilla/web test:e2e session-persistence
 *
 * Sunucu aynı yerel veritabanı ve `SESSION_SECRET` ile, `CHAT_DISCOVERY_ENABLED=true` çalışmalı.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateRawToken, hashPassword, hashToken } from "@arilla/core";
import { createDatabase } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, type CdpPage, findChrome } from "./cdp.ts";

function requireLocal(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} tanımlı değil`);
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(value).hostname)) {
    throw new Error(`${name} yerel değil; E2E yalnızca yerelde çalışır.`);
  }
  return value;
}

const BASE = requireLocal("E2E_BASE_URL").replace(/\/+$/, "");
const CHROME = findChrome();
const SHOTS = process.env.SCREENSHOT_DIR;
const PASSWORD = "Mavi-Kedi-Pazar-42";
const TAG = `oturum-${Date.now().toString(36)}`;
const DAY = 24 * 60 * 60;

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const profile = mkdtempSync(join(tmpdir(), "arilla-profile-"));
const email = `${TAG}@example.test`;
const otherEmail = `${TAG}-baska@example.test`;
let userId = 0;
let adminId = 0;
let browser: Browser;
let page: CdpPage;

async function until(check: () => Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    // Gezinme sırasında `evaluate` hata verebilir; yeniden denenir.
    if (await check().catch(() => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`zaman aşımı: ${what}`);
}

const here = () => page.evaluate<string>("location.pathname + location.search");
const bodyText = () => page.evaluate<string>("document.body.innerText");

async function sessionCookie(): Promise<{ value: string; expires: number } | undefined> {
  const { cookies } = await page.send<{
    cookies: { name: string; value: string; expires: number }[];
  }>("Network.getCookies", { urls: [BASE] });
  return cookies.find((cookie) => cookie.name === "session");
}
const daysLeft = (expires: number) => (expires - Date.now() / 1000) / DAY;

/** `/hesap` oturumsuz ziyaretçiyi girişe atar; kalıyorsa ve hesabın e-postası görünüyorsa tanınmıştır. */
async function expectSignedInAs(address: string): Promise<void> {
  await page.goto(`${BASE}/hesap`);
  expect(await here()).toBe("/hesap");
  expect(await bodyText()).toContain(address);
}
async function expectSignedOut(): Promise<void> {
  await page.goto(`${BASE}/hesap`);
  expect(await here()).toMatch(/^\/giris/);
}

async function shot(name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(), "base64"));
}

async function open(): Promise<void> {
  browser = await Browser.launch(CHROME as string, profile);
  page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
}

async function fill(selector: string, value: string): Promise<void> {
  await page.click(selector);
  await page.send("Input.insertText", { text: value });
}

async function signIn(address: string): Promise<void> {
  await page.goto(`${BASE}/giris/eposta`);
  // Hidrasyondan önce yazılan değer kaybolabilir.
  await until(
    () => page.evaluate<boolean>("document.readyState === 'complete'"),
    "giriş sayfası",
  );
  await new Promise((resolve) => setTimeout(resolve, 500));
  await fill("input[name=email]", address);
  await fill("input[name=password]", PASSWORD);
  await page.click("form button[type=submit]");
  await until(async () => (await here()) === "/", "giriş sonrası ana sayfa");
}

/** Oturumun bütün zamanlarını `days` gün geriye iter: o kadar süre geçmiş gibi. */
async function age(token: string, days: number): Promise<void> {
  await owner.query(
    `UPDATE session SET created_at = created_at - make_interval(days => $2),
            expires_at = expires_at - make_interval(days => $2),
            last_used_at = last_used_at - make_interval(days => $2),
            admin_last_active_at = admin_last_active_at - make_interval(days => $2)
      WHERE token_hash = $1`,
    [hashToken(token), days],
  );
}

beforeAll(async () => {
  if (!CHROME) return;
  const hash = await hashPassword(PASSWORD);
  for (const [address, role] of [
    [email, "user"],
    [otherEmail, "user"],
    [`${TAG}-admin@example.test`, "admin"],
  ] as const) {
    const res = await owner.query(
      "INSERT INTO app_user (email, email_verified_at, role) VALUES ($1, now(), $2) RETURNING id",
      [address, role],
    );
    const id = Number(res.rows[0].id);
    if (role === "admin") adminId = id;
    else if (address === email) userId = id;
    await owner.query("INSERT INTO password_credential (user_id, password_hash) VALUES ($1, $2)", [
      id,
      hash,
    ]);
  }
  await open();
});

afterAll(async () => {
  await browser?.close();
  rmSync(profile, { recursive: true, force: true });
  await owner.end();
});

describe.skipIf(!CHROME)("oturum ömrü - gerçek tarayıcı", () => {
  let token = "";

  it("şifreyle giriş: kalıcı 90 günlük çerez, ana sayfa hesabı tanır", async () => {
    await signIn(email);
    const cookie = await sessionCookie();
    token = cookie?.value ?? "";
    expect(daysLeft(cookie?.expires ?? 0)).toBeGreaterThan(89.9);
    await expectSignedInAs(email);
  });

  it("sekme kapatıp açma, yenileme ve ana sayfaya dönüş", async () => {
    const previous = page;
    page = await browser.newPage();
    await previous.send("Page.close").catch(() => {});
    await expectSignedInAs(email);
    await page.goto(`${BASE}/`);
    await page.goto(`${BASE}/`);
    await expectSignedInAs(email);
  });

  it("tarayıcıyı tamamen kapatıp açma", async () => {
    await browser.quit();
    await open();
    expect((await sessionCookie())?.value).toBe(token);
    await expectSignedInAs(email);
    await shot("01-tarayici-yeniden");
  });

  it("internet kesilip gelince oturum durur", async () => {
    const network = (offline: boolean) =>
      page.send("Network.emulateNetworkConditions", {
        offline,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
    await network(true);
    await page.send("Page.navigate", { url: `${BASE}/hesap` }).catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 500));
    await network(false);
    expect((await sessionCookie())?.value).toBe(token);
    await expectSignedInAs(email);
  });

  it("uzun aradan (uyku) sonra ilk açılışta süre ve çerez birlikte yenilenir", async () => {
    await age(token, 60);
    await page.goto(`${BASE}/`);
    const cookie = await sessionCookie();
    const res = await owner.query("SELECT expires_at FROM session WHERE token_hash = $1", [
      hashToken(token),
    ]);
    const stored = (res.rows[0].expires_at as Date).getTime() / 1000;
    expect(daysLeft(stored)).toBeGreaterThan(89.9);
    expect(Math.abs((cookie?.expires ?? 0) - stored)).toBeLessThan(120);
    await expectSignedInAs(email);
  });

  it("geçerli oturumla ilk mesaj kullanıcının hesabına bağlanır", async () => {
    await page.goto(`${BASE}/`);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await fill("textarea[name=q]", `${TAG} koşu ayakkabısı`);
    await page.click("search button[type=submit]");
    await until(async () => (await here()).startsWith("/?s="), "sohbet açılışı");
    const id = new URL(`${BASE}${await here()}`).searchParams.get("s");
    const res = await owner.query("SELECT user_id FROM conversation WHERE id = $1", [id]);
    expect(Number(res.rows[0].user_id)).toBe(userId);
    expect(await bodyText()).toContain(`${TAG} koşu ayakkabısı`);
    await shot("02-sohbet");

    // Başka hesap aynı sohbet adresini göremez.
    const path = await here();
    await page.send("Network.clearBrowserCookies");
    await signIn(otherEmail);
    await page.goto(`${BASE}${path}`);
    expect(await bodyText()).not.toContain(`${TAG} koşu ayakkabısı`);
    await expectSignedInAs(otherEmail);
    await page.send("Network.clearBrowserCookies");
    await page.setCookie(BASE, "session", token);
    await expectSignedInAs(email);
  });

  it("yönetim süresi dolunca normal site oturumu kalır; yalnız gerçek tıklama etkinlik sayılır", async () => {
    await page.send("Network.clearBrowserCookies");
    // Personel şifreyle giremez (karar 0150): yönetici oturumu veritabanına yazılıp çereze konur.
    const adminToken = generateRawToken();
    await owner.query(
      `INSERT INTO session (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() + interval '90 days')`,
      [adminId, hashToken(adminToken)],
    );
    await page.setCookie(BASE, "session", adminToken);
    const activeAt = async () =>
      (
        await owner.query("SELECT admin_last_active_at FROM session WHERE token_hash = $1", [
          hashToken(adminToken),
        ])
      ).rows[0].admin_last_active_at as Date | null;

    await page.goto(`${BASE}/yonetim`);
    expect(await here()).toBe("/yonetim");
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect(await activeAt()).toBeNull();
    await page.click("h1");
    await until(async () => (await activeAt()) !== null, "etkileşim kaydı");

    await age(adminToken, 8);
    await page.goto(`${BASE}/yonetim`);
    expect(await here()).toBe("/yonetim/giris?neden=sure");
    await shot("03-yonetim-suresi-doldu");
    await expectSignedInAs(`${TAG}-admin@example.test`);
    expect((await sessionCookie())?.value).toBe(adminToken);
    await owner.query("DELETE FROM session WHERE user_id = $1", [adminId]);
  });

  it("çıkış yapan, iptal edilen ve süresi dolan oturum yeniden kullanılamaz", async () => {
    await page.send("Network.clearBrowserCookies");
    await signIn(email);
    const signedOut = (await sessionCookie())?.value ?? "";
    await page.goto(`${BASE}/hesap`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await page.evaluate(
      "[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Yönet').click()",
    );
    await until(
      () => page.evaluate<boolean>("!!document.querySelector('[role=menu] form button')"),
      "hesap menüsü",
    );
    await page.click("[role=menu] form button");
    await until(async () => (await sessionCookie()) === undefined, "çıkış");
    await page.setCookie(BASE, "session", signedOut);
    await expectSignedOut();

    for (const [days, expires] of [
      [0, "now() - interval '1 minute'"],
      [181, "now() + interval '30 days'"],
    ] as const) {
      const raw = generateRawToken();
      await owner.query(
        `INSERT INTO session (user_id, token_hash, created_at, expires_at)
         VALUES ($1, $2, now() - make_interval(days => $3), ${expires})`,
        [userId, hashToken(raw), days],
      );
      await page.setCookie(BASE, "session", raw);
      await expectSignedOut();
    }

    await page.send("Network.clearBrowserCookies");
    await signIn(email);
    const revoked = (await sessionCookie())?.value ?? "";
    await owner.query("DELETE FROM session WHERE token_hash = $1", [hashToken(revoked)]);
    await expectSignedOut();
  });
});
