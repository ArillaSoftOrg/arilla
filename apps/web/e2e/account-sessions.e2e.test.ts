/**
 * `/hesap/oturumlar` (karar 0370): çalışan bir Next sunucusu + gerçek başsız Chrome (CDP). Yalnızca YEREL
 * veritabanı, Redis ve sunucu; sunucu ve test aynı `SESSION_SECRET` ile çalışmalıdır.
 *
 *   E2E_BASE_URL=http://localhost:3331 DATABASE_URL_OWNER=<yerel> REDIS_URL=<yerel> SESSION_SECRET=<sunucuyla aynı> \
 *     pnpm --filter @arilla/web test:e2e account-sessions
 *
 * Sunucu `PRODUCT_ACCESS=open` ile açılmalıdır.
 */
import { generateRawToken, hashPassword, hashToken } from "@arilla/core";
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
const TAG = `ses${Date.now().toString(36)}`;
const PASSWORD = `${TAG}-Parola-123`;
const client = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;

const UA = {
  phone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  app: "ManiCepte/1.0",
  foreign: "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0",
};

let browser: Browser | undefined;
let page: CdpPage;
const userIds: number[] = [];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await client.query(sql, params)).rows as T[];
}

async function until(expression: string, what: string, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await page.evaluate<boolean>(`Boolean(${expression})`).catch(() => false)) return;
    await wait(150);
  }
  const tail = await page.evaluate<string>("document.body.innerText.slice(0, 600)");
  throw new Error(`zaman aşımı: ${what} :: ${tail}`);
}

async function addUser(name: string, withPassword = false): Promise<number> {
  const rows = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ($1, 'user') RETURNING id",
    [`${TAG}-${name}@test.local`],
  );
  const id = Number(rows[0]?.id);
  userIds.push(id);
  if (withPassword) {
    await q("INSERT INTO password_credential (user_id, password_hash) VALUES ($1, $2)", [
      id,
      await hashPassword(PASSWORD),
    ]);
  }
  return id;
}

/** `ageHours`: giriş anı (1 saatten eskiyse kritik işlem yeniden doğrulama ister). */
async function addSession(userId: number, userAgent: string | null, ageHours = 0): Promise<string> {
  const token = generateRawToken();
  await q(
    `INSERT INTO session (user_id, token_hash, expires_at, user_agent, created_at)
     VALUES ($1, $2, now() + interval '1 day', $3, now() - make_interval(hours => $4))`,
    [userId, hashToken(token), userAgent, ageHours],
  );
  return token;
}

const sessionHashes = async (userId: number) =>
  (
    await q<{ token_hash: string }>(
      "SELECT token_hash FROM session WHERE user_id = $1 ORDER BY token_hash",
      [userId],
    )
  ).map((row) => row.token_hash);

const hashes = (...tokens: string[]) => tokens.map(hashToken).sort();

async function openAs(token: string): Promise<void> {
  await page.setCookie(BASE, "session", token);
  await page.goto(`${BASE}/hesap/oturumlar`);
  await until(
    `[...document.querySelectorAll('h1')].some((h) => h.textContent === 'Oturumlar ve cihazlar')`,
    "oturum sayfası",
  );
  await wait(1500); // hidrasyon
}

const names = () =>
  page.evaluate<string[]>(
    "[...document.querySelectorAll('main li h3')].map((h) => h.textContent.trim())",
  );

const click = (text: string, scope = "document") =>
  page.evaluate<boolean>(`(() => {
    const root = ${scope === "document" ? "document" : `document.querySelector(${JSON.stringify(scope)})`};
    const el = [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent.trim() === ${JSON.stringify(text)});
    if (!el) return false;
    el.focus();
    el.click();
    return true;
  })()`);

const DIALOG = "dialog[open]";
const dialogOpen = `document.querySelector('${DIALOG}')`;
const dialogText = () => page.evaluate<string>(`${dialogOpen}?.innerText ?? ''`);
const status = () =>
  page.evaluate<string>("document.querySelector('main [role=status]')?.textContent ?? ''");

async function typePassword(value: string): Promise<void> {
  await page.evaluate(`(() => {
    const input = document.querySelector('${DIALOG} input[name=password]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
}

beforeAll(async () => {
  if (!CHROME) return;
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
});

afterAll(async () => {
  await browser?.close();
  if (userIds.length > 0) {
    await q("DELETE FROM session WHERE user_id = ANY($1)", [userIds]);
    await q("DELETE FROM password_credential WHERE user_id = ANY($1)", [userIds]);
    await q("DELETE FROM app_user WHERE id = ANY($1)", [userIds]);
  }
  await client.end();
});

describe.skipIf(!CHROME)("/hesap/oturumlar (gerçek Chrome)", () => {
  it("yalnız kendi oturumlarını listeler; token, özet ya da user agent sayfaya gitmez", async () => {
    const userId = await addUser("liste");
    const current = await addSession(userId, null);
    const phone = await addSession(userId, UA.phone);
    await addSession(userId, UA.app);
    await addSession(await addUser("yabanci"), UA.foreign);

    await openAs(current);
    const list = await names();
    expect(list).toHaveLength(3);
    // Karar 0378: mevcut oturum kendi başlıklı bölümünde ve ilk sırada.
    const sections = await page.evaluate<string[]>(
      "[...document.querySelectorAll('main li')].map((li) => li.closest('section')?.querySelector('h2')?.textContent.trim() ?? '')",
    );
    expect(sections).toEqual(["Mevcut oturum", "Diğer oturumlar (2)", "Diğer oturumlar (2)"]);
    expect(list).toContain("Safari · Telefon");
    expect(list.some((name) => name.startsWith("ManiCepte uygulaması"))).toBe(true);
    expect(list.join()).not.toContain("Firefox");
    // Mevcut oturumun kendi "Sonlandır" düğmesi yoktur.
    expect(
      await page.evaluate<number>(
        "document.querySelectorAll('main li button[aria-label^=\"Sonlandır:\"]').length",
      ),
    ).toBe(2);
    const html = await page.evaluate<string>("document.documentElement.outerHTML");
    for (const secret of [current, phone, hashToken(current), hashToken(phone), "iPhone OS"]) {
      expect(html).not.toContain(secret);
    }
  });

  it("Vazgeç ve Esc hiçbir oturumu kapatmaz; odak açan düğmeye döner", async () => {
    const userId = await addUser("vazgec");
    const current = await addSession(userId, null);
    const phone = await addSession(userId, UA.phone);
    await openAs(current);

    for (const close of ["button", "escape"] as const) {
      expect(await click("Sonlandır")).toBe(true);
      await until(dialogOpen, "onay penceresi");
      expect(await dialogText()).toContain("Bu oturum sonlandırılsın mı?");
      if (close === "button") expect(await click("Vazgeç", DIALOG)).toBe(true);
      else await page.press("Escape");
      await until(`!${dialogOpen}`, "pencere kapanışı");
      expect(await page.evaluate<string>("document.activeElement.textContent.trim()")).toBe(
        "Sonlandır",
      );
    }
    expect(await sessionHashes(userId)).toEqual(hashes(current, phone));
  });

  it("taze girişte tek oturum sonlandırılır, şifre istenmez, diğerleri kalır", async () => {
    const userId = await addUser("tek", true);
    const current = await addSession(userId, null);
    const phone = await addSession(userId, UA.phone);
    const app = await addSession(userId, UA.app);
    await openAs(current);

    expect(
      await page.evaluate<boolean>(`(() => {
        const el = document.querySelector('button[aria-label^="Sonlandır: Safari · Telefon"]');
        el?.click();
        return Boolean(el);
      })()`),
    ).toBe(true);
    await until(dialogOpen, "onay penceresi");
    expect(await page.evaluate<boolean>(`Boolean(document.querySelector('${DIALOG} input'))`)).toBe(
      false,
    );
    expect(await click("Oturumu sonlandır", DIALOG)).toBe(true);
    await until(`!${dialogOpen}`, "pencere kapanışı");
    expect(await status()).toBe("1 oturum sonlandırıldı.");
    await until("document.querySelectorAll('main li').length === 2", "liste yenilendi");
    expect((await names()).join()).not.toContain("Safari · Telefon");
    expect(await sessionHashes(userId)).toEqual(hashes(current, app));
    expect(phone).not.toBe("");
  });

  it("eski girişte şifre istenir: yanlış şifre hiçbir şey kapatmaz, doğrusu diğerlerini kapatır", async () => {
    const userId = await addUser("sifreli", true);
    const current = await addSession(userId, null, 2);
    const phone = await addSession(userId, UA.phone, 3);
    const app = await addSession(userId, UA.app, 3);
    await openAs(current);

    expect(await click("Diğer tüm cihazlardan çıkış yap")).toBe(true);
    await until(dialogOpen, "onay penceresi");
    // Karar 0395: şifre istense de ilk odak güvenli düğmededir.
    expect(await page.evaluate<string>("document.activeElement.textContent.trim()")).toBe("Vazgeç");
    await typePassword(`${PASSWORD}-yanlis`);
    expect(await click("Diğerlerinden çıkış yap", DIALOG)).toBe(true);
    await until(`${dialogOpen}?.querySelector('[role=alert]')`, "hata metni");
    expect(await dialogText()).toContain("Şifre hatalı.");
    expect(await sessionHashes(userId)).toEqual(hashes(current, phone, app));

    await typePassword(PASSWORD);
    expect(await click("Diğerlerinden çıkış yap", DIALOG)).toBe(true);
    await until(`!${dialogOpen}`, "pencere kapanışı");
    expect(await status()).toBe("2 oturum sonlandırıldı.");
    await until("document.querySelectorAll('main li').length === 1", "yalnız bu cihaz");
    expect(await page.evaluate<string>("document.body.innerText")).toContain(
      "Başka açık oturumun yok.",
    );
    expect(await sessionHashes(userId)).toEqual(hashes(current));
  });

  it("şifresiz hesapta eski giriş: yalnız yeniden giriş bağlantısı, oturum kapanmaz", async () => {
    const userId = await addUser("sifresiz");
    const current = await addSession(userId, null, 2);
    const phone = await addSession(userId, UA.phone, 3);
    await openAs(current);

    expect(await click("Tüm oturumları sonlandır")).toBe(true);
    await until(dialogOpen, "onay penceresi");
    expect(await dialogText()).toContain("yeniden giriş yapman gerekiyor");
    expect(
      await page.evaluate<boolean>(`Boolean(document.querySelector('${DIALOG} [type=submit]'))`),
    ).toBe(false);
    expect(
      await page.evaluate<string>(
        `document.querySelector('${DIALOG} a')?.getAttribute('href') ?? ''`,
      ),
    ).toBe("/giris?next=%2Fhesap%2Foturumlar");
    expect(await sessionHashes(userId)).toEqual(hashes(current, phone));
  });

  it("tüm oturumlar: bu cihaz dahil kapanır ve girişe gidilir", async () => {
    const userId = await addUser("hepsi");
    const current = await addSession(userId, null);
    await addSession(userId, UA.phone);
    await openAs(current);

    expect(await click("Tüm oturumları sonlandır")).toBe(true);
    await until(dialogOpen, "onay penceresi");
    expect(await click("Bu cihaz dahil çıkış yap", DIALOG)).toBe(true);
    await until("location.pathname === '/giris'", "giriş sayfası");
    expect(await sessionHashes(userId)).toEqual([]);
    await page.goto(`${BASE}/hesap/oturumlar`);
    await until("location.pathname === '/giris'", "oturumsuz erişim girişe döner");
  });

  it("390 px: yatay taşma yok, sonlandırma düğmeleri en az 44 px", async () => {
    const userId = await addUser("mobil");
    const current = await addSession(userId, null);
    await addSession(userId, UA.phone);
    await page.setViewport({ width: 390, height: 800, touch: true });
    await openAs(current);
    expect(
      await page.evaluate<number>(
        "document.documentElement.scrollWidth - document.documentElement.clientWidth",
      ),
    ).toBeLessThanOrEqual(0);
    // Hiç çizilmeyen düğmeler (mobilde gizlenen hesap menüsü) dokunma hedefi değildir; çizilenlerin
    // sayısı sabittir ki bir düğme kaybolursa test bunu da görsün.
    const heights = await page.evaluate<number[]>(
      "[...document.querySelectorAll('main button')].filter((b) => b.getClientRects().length > 0).map((b) => Math.round(b.getBoundingClientRect().height))",
    );
    // "Diğer tüm cihazlardan çıkış yap", "Sonlandır", "Tüm oturumları sonlandır".
    expect(heights).toHaveLength(3);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  });
});
