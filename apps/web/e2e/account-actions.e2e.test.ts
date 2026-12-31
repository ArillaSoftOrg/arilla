/**
 * Hesap işlemleri, gerçek başsız Chrome (CDP): misafir erişimi, veri indirme yetkisi, geçmiş silme
 * onayı, hesap silme hata durumu. Silme hataları geçici veritabanı tetikleyicisiyle üretilir;
 * yalnızca izole yerel veritabanında koşar.
 *
 *   E2E_BASE_URL=http://localhost:3459 pnpm --filter @arilla/web test:e2e account-actions
 *
 * Sunucu aynı yerel veritabanı ve `SESSION_SECRET` ile, `PRODUCT_ACCESS=open` çalışmalı;
 * veritabanında tohum ürün bulunmalı (`pnpm seed`). `SCREENSHOT_DIR` verilirse görüntü yazar.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateRawToken, hashToken } from "@arilla/core";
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
const TAG = `hesap-${Date.now().toString(36)}`;

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
type User = { id: number; email: string; token: string };
let a: User;
let b: User;
let browser: Browser;
let page: CdpPage;

async function seedUser(key: string): Promise<User> {
  const email = `${TAG}-${key}@example.test`;
  const res = await owner.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [email]);
  const id = Number(res.rows[0].id);
  const token = generateRawToken();
  await owner.query(
    "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')",
    [id, hashToken(token)],
  );
  await owner.query(
    "INSERT INTO product_view (user_id, session_id, product_id) SELECT $1, 'account', id FROM product ORDER BY id LIMIT 2",
    [id],
  );
  return { id, email, token };
}

const count = async (sql: string, id: number) => Number((await owner.query(sql, [id])).rows[0].n);
const views = (user: User) =>
  count("SELECT count(*) AS n FROM product_view WHERE user_id = $1", user.id);
const accounts = (user: User) => count("SELECT count(*) AS n FROM app_user WHERE id = $1", user.id);

/** Yalnız `user`ın satırını silen DELETE hata verir; diğer testlerin verisine dokunmaz. */
async function blockDelete(table: "product_view" | "app_user", user: User): Promise<void> {
  const column = table === "app_user" ? "id" : "user_id";
  await owner.query(
    `CREATE OR REPLACE FUNCTION e2e_block_delete() RETURNS trigger LANGUAGE plpgsql
       AS $$ BEGIN RAISE EXCEPTION 'e2e'; END $$`,
  );
  await owner.query(
    `CREATE TRIGGER e2e_block_delete BEFORE DELETE ON ${table} FOR EACH ROW
       WHEN (OLD.${column} = ${user.id}) EXECUTE FUNCTION e2e_block_delete()`,
  );
}
const unblock = (table: "product_view" | "app_user") =>
  owner.query(`DROP TRIGGER IF EXISTS e2e_block_delete ON ${table}`);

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
const inDialog = (expression: string) =>
  page.evaluate<boolean>(
    `(() => { const d = document.querySelector('[role="alertdialog"]'); return ${expression}; })()`,
  );
const dialogShows = (text: string) =>
  until(() => inDialog(`!!d && d.innerText.includes(${JSON.stringify(text)})`), text);

async function open(path: string, user: User | null, width = 1280): Promise<void> {
  await page.send("Network.clearBrowserCookies");
  if (user) await page.setCookie(BASE, "session", user.token);
  await page.setViewport({ width, height: 900 });
  await page.goto(`${BASE}${path}`);
}

/** Metni verilen düğmeye basar; hidrasyon bitmeden tıklama kaybolmasın diye React'i bekler. */
async function press(label: string): Promise<void> {
  const find = `[...document.querySelectorAll("button")].find((el) => el.textContent.trim() === ${JSON.stringify(label)})`;
  await until(
    () =>
      page.evaluate<boolean>(
        `(() => { const el = ${find}; return !!el && !el.disabled && Object.keys(el).some((k) => k.startsWith("__reactProps")); })()`,
      ),
    `düğme: ${label}`,
  );
  await page.evaluate(`${find}.click()`);
}

/** Onay düğmesi tetikleyiciyle aynı adı taşıyabilir: pencerenin gönder düğmesine basılır. */
async function confirmDialog(): Promise<void> {
  const find = `document.querySelector('[role="alertdialog"] button[type="submit"]')`;
  await until(() => page.evaluate<boolean>(`!!${find} && !${find}.disabled`), "onay düğmesi");
  await page.evaluate(`${find}.click()`);
}

async function shot(name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(), "base64"));
}

describe.skipIf(!CHROME)("hesap işlemleri (tarayıcı)", () => {
  beforeAll(async () => {
    a = await seedUser("a");
    b = await seedUser("b");
    browser = await Browser.launch(CHROME as string);
    page = await browser.newPage();
  });

  afterAll(async () => {
    await unblock("product_view");
    await unblock("app_user");
    await owner.query("DROP FUNCTION IF EXISTS e2e_block_delete()");
    await owner.query("DELETE FROM app_user WHERE email LIKE $1", [`${TAG}-%`]);
    await browser?.close();
    await owner.end();
  });

  it("misafir: hesap sayfaları girişe yönlenir, /hesap-silme açık kalır", async () => {
    for (const path of ["/hesap", "/hesap/gizlilik", "/gecmis"]) {
      await open(path, null);
      expect(await here()).toBe(`/giris?next=${encodeURIComponent(path)}`);
    }
    for (const width of [1280, 390]) {
      await open("/hesap-silme", null, width);
      expect(await here()).toBe("/hesap-silme");
      expect(
        await page.evaluate<boolean>(
          `!!document.querySelector("header") && !!document.querySelector("footer") &&
           !!document.querySelector('main a[href="/"]') &&
           document.documentElement.scrollWidth <= innerWidth &&
           document.querySelector("h1").getBoundingClientRect().left >= 12`,
        ),
      ).toBe(true);
      await shot(`hesap-silme-${width}`);
    }
  });

  it("veri indirme: her oturum yalnız kendi verisini alır", async () => {
    for (const [self, other] of [
      [a, b],
      [b, a],
    ] as const) {
      await open("/hesap/gizlilik", self);
      expect(
        await page.evaluate<boolean>(`!!document.querySelector('a[href="/hesap/veri-indir"]')`),
      ).toBe(true);
      const text = await page.evaluate<string>(
        `fetch("/hesap/veri-indir?userId=${other.id}").then((r) => r.text())`,
      );
      expect(text).toContain(self.email);
      expect(text).not.toContain(other.email);
    }
    await open("/hesap-silme", null);
    const guest = await page.evaluate<string>(`fetch("/hesap/veri-indir").then((r) => r.text())`);
    expect(guest).not.toContain(TAG);
  });

  it("geçmiş silme: onaysız silmez, hatayı söyler, onayla yalnız kendi geçmişini siler", async () => {
    await open("/gecmis", a, 390);
    await press("Geçmişi sil");
    await dialogShows("Bu işlem geri alınamaz.");
    expect(await views(a)).toBe(2);
    await press("Vazgeç");
    await until(() => inDialog("!d"), "onay kapanır");

    await blockDelete("product_view", a);
    await press("Geçmişi sil");
    await confirmDialog();
    await dialogShows("Geçmişin silinemedi");
    await shot("gecmis-hata");
    expect(await views(a)).toBe(2);
    await unblock("product_view");

    await confirmDialog();
    await until(async () => (await bodyText()).includes("Henüz gezindiğin ürün yok."), "boş liste");
    expect(await views(a)).toBe(0);
    expect(await views(b)).toBe(2);
  });

  it("hesap silme: hatada mesaj ve açık düğmeler, sonra yalnız kendi hesabı silinir", async () => {
    await open("/hesap/sifre", a, 390);
    await blockDelete("app_user", a);
    await press("Hesabı sil");
    await press("Hesabımı sil");
    await dialogShows("Hesabın silinemedi");
    await shot("hesap-silme-hata");
    expect(await inDialog(`[...d.querySelectorAll("button")].every((b) => !b.disabled)`)).toBe(
      true,
    );
    // Dar ekranda onay kutusu ve mesajı ekranın içinde kalır.
    expect(
      await inDialog(
        "(() => { const r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()",
      ),
    ).toBe(true);
    expect(await accounts(a)).toBe(1);
    await unblock("app_user");

    await press("Hesabımı sil");
    await until(async () => (await here()) === "/", "ana sayfaya yönlenir");
    expect(await accounts(a)).toBe(0);
    expect(await accounts(b)).toBe(1);
  });
});
