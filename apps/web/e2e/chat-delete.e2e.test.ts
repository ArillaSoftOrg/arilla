/**
 * Sohbet silme (karar 0367), gerçek başsız Chrome (CDP): Kütüphane satırı ve açık sohbet, sahiplik,
 * oturum ve veritabanı hataları; telefon/masaüstü, açık/koyu tema. Yalnızca izole yerel veritabanı.
 *
 *   E2E_BASE_URL=http://localhost:3459 pnpm --filter @arilla/web test:e2e chat-delete
 *
 * Sunucu aynı yerel veritabanı ve `SESSION_SECRET` ile; `PRODUCT_ACCESS=open`,
 * `CHAT_DISCOVERY_ENABLED=true`, `CHAT_SHARE_ENABLED=true`, `CHAT_SHARE_USERS=*` çalışmalı. Model
 * anahtarı GEREKMEZ (sohbetler doğrudan tohumlanır). `SCREENSHOT_DIR` verilirse görüntü yazar.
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
const TAG = `sil-${Date.now().toString(36)}`;

const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
type User = { id: number; token: string };
let a: User;
let b: User;
let browser: Browser;
let page: CdpPage;

async function seedUser(key: string): Promise<User> {
  const res = await owner.query("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
    `${TAG}-${key}@example.test`,
  ]);
  const id = Number(res.rows[0].id);
  const token = generateRawToken();
  await owner.query(
    "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')",
    [id, hashToken(token)],
  );
  return { id, token };
}

async function seedChat(user: User, title: string): Promise<string> {
  const res = await owner.query(
    "INSERT INTO conversation (user_id, title, message_count) VALUES ($1, $2, 2) RETURNING id",
    [user.id, title],
  );
  const id = res.rows[0].id as string;
  await owner.query(
    `INSERT INTO chat_message (conversation_id, seq, role, kind, content)
     VALUES ($1, 1, 'user', 'text', $2), ($1, 2, 'assistant', 'notice', 'Deneme yanıtı.')`,
    [id, title],
  );
  await owner.query(
    `INSERT INTO chat_attachment (conversation_id, user_id, mime_type, data, width, height, sha256)
     VALUES ($1, $2, 'image/png', '\\x01'::bytea, 1, 1, repeat('a', 64))`,
    [id, user.id],
  );
  return id;
}

/** Sohbet + mesajlar + fotoğraf satır sayısı: tam sohbet 4, silinmiş 0. */
const rows = async (id: string) =>
  Number(
    (
      await owner.query(
        `SELECT (SELECT count(*) FROM conversation WHERE id = $1)
              + (SELECT count(*) FROM chat_message WHERE conversation_id = $1)
              + (SELECT count(*) FROM chat_attachment WHERE conversation_id = $1) AS n`,
        [id],
      )
    ).rows[0].n,
  );

async function until(check: () => Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await check().catch(() => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`zaman aşımı: ${what}`);
}

const here = () => page.evaluate<string>("location.pathname + location.search");
const DIALOG = `document.querySelector('[role="alertdialog"]')`;
const dialogShows = (text: string) =>
  until(
    () => page.evaluate<boolean>(`!!${DIALOG}?.innerText.includes(${JSON.stringify(text)})`),
    text,
  );
const dialogGone = () => until(() => page.evaluate<boolean>(`!${DIALOG}`), "onay kapanır");

/** Seçiciyle (ya da adıyla) düğmeye basar; hidrasyondan önce tıklama kaybolmasın diye React'i bekler. */
async function press(find: string): Promise<void> {
  await until(
    () =>
      page.evaluate<boolean>(
        `(() => { const el = ${find}; return !!el && !el.disabled && Object.keys(el).some((k) => k.startsWith("__reactProps")); })()`,
      ),
    `düğme: ${find}`,
  );
  await page.evaluate(`${find}.click()`);
}
const byText = (label: string) =>
  `[...document.querySelectorAll("button")].find((el) => el.textContent.trim() === ${JSON.stringify(label)})`;
const rowDelete = (title: string) =>
  `document.querySelector('button[aria-label=${JSON.stringify(`Sohbeti sil: ${title}`)}]')`;
const headerDelete = `[...document.querySelectorAll("header button")].find((el) => el.textContent.trim() === "Sohbeti sil")`;
const libraryTrigger = `[...document.querySelectorAll('header button[aria-haspopup="dialog"]')].find((el) => el.textContent.includes("Kütüphane"))`;

async function open(
  path: string,
  user: User,
  width = 1280,
  scheme: "light" | "dark" = "light",
): Promise<void> {
  await page.send("Network.clearBrowserCookies");
  await page.setCookie(BASE, "session", user.token);
  await page.setViewport({ width, height: 800, touch: width < 640 });
  await page.setColorScheme(scheme);
  await page.goto(`${BASE}${path}`);
}

/** Diyalog tamamen ekranda ve sayfa yatay taşmıyor. */
async function expectFits(): Promise<void> {
  expect(
    await page.evaluate<boolean>(
      `(() => { const r = ${DIALOG}.getBoundingClientRect();
         return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight &&
                document.documentElement.scrollWidth <= innerWidth; })()`,
    ),
  ).toBe(true);
}

async function shot(name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  // Açılış canlandırması bitsin.
  await new Promise((resolve) => setTimeout(resolve, 400));
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(), "base64"));
}

describe.skipIf(!CHROME)("sohbet silme (tarayıcı)", () => {
  beforeAll(async () => {
    a = await seedUser("a");
    b = await seedUser("b");
    browser = await Browser.launch(CHROME as string);
    page = await browser.newPage();
  });

  afterAll(async () => {
    await owner.query("DROP TRIGGER IF EXISTS e2e_block_chat_delete ON conversation");
    await owner.query("DROP FUNCTION IF EXISTS e2e_block_chat_delete()");
    await owner.query("DELETE FROM app_user WHERE email LIKE $1", [`${TAG}-%`]);
    await browser?.close();
    await owner.end();
  });

  for (const width of [1280, 390, 320]) {
    for (const scheme of ["light", "dark"] as const) {
      const key = `${width}-${scheme}`;

      it(`${key}: Kütüphane satırından onayla siler, açık sohbette kalır`, async () => {
        const open_ = await seedChat(a, `Açık sohbet ${key}`);
        const gone = await seedChat(a, `Silinecek sohbet ${key}`);
        await open(`/?s=${open_}`, a, width, scheme);
        await press(libraryTrigger);
        await until(
          () => page.evaluate<boolean>(`!!${rowDelete(`Silinecek sohbet ${key}`)}`),
          "satır",
        );
        await shot(`kutuphane-${key}`);
        await press(rowDelete(`Silinecek sohbet ${key}`));
        await dialogShows("Bu işlem geri alınamaz.");
        await dialogShows(`Silinecek sohbet ${key}`);
        await expectFits();
        await shot(`kutuphane-onay-${key}`);

        // Escape yalnız onayı kapatır; panel açık kalır, hiçbir şey silinmez.
        await page.press("Escape");
        await dialogGone();
        expect(await page.evaluate<boolean>(`!!${rowDelete(`Silinecek sohbet ${key}`)}`)).toBe(
          true,
        );
        expect(await rows(gone)).toBe(4);

        await press(rowDelete(`Silinecek sohbet ${key}`));
        await press(byText("Evet, sil"));
        await until(
          () => page.evaluate<boolean>(`!${rowDelete(`Silinecek sohbet ${key}`)}`),
          "satır gider",
        );
        expect(await rows(gone)).toBe(0);
        expect(await rows(open_)).toBe(4);
        expect(await here()).toBe(`/?s=${open_}`);
      });

      it(`${key}: açık sohbet silinince ana sayfaya döner`, async () => {
        const id = await seedChat(a, `Başlıktan ${key}`);
        await open(`/?s=${id}`, a, width, scheme);
        // Mobil öykünmede `innerWidth` taşan içerikle büyür; istenen genişlikle karşılaştırılır.
        expect(
          await page.evaluate<number>("document.documentElement.scrollWidth"),
        ).toBeLessThanOrEqual(width);
        await shot(`sohbet-${key}`);
        await press(headerDelete);
        await dialogShows("Bu işlem geri alınamaz.");
        await expectFits();
        await shot(`sohbet-onay-${key}`);
        await press(byText("Evet, sil"));
        await until(async () => (await here()) === "/", "ana sayfa");
        expect(await rows(id)).toBe(0);
      });
    }
  }

  it("başlık çubuğu ara genişliklerde de taşmaz", async () => {
    const id = await seedChat(a, "Genişlik");
    for (const width of [320, 360, 375, 390, 414, 440, 640, 768]) {
      await open(`/?s=${id}`, a, width);
      await until(() => page.evaluate<boolean>(`!!${headerDelete}`), "başlık");
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(
        await page.evaluate<number>("document.documentElement.scrollWidth"),
        `${width}px`,
      ).toBeLessThanOrEqual(width);
      // Çubuktaki her görünür düğme ve bağlantı ekranın içinde kalır.
      const outside = await page.evaluate<string[]>(
        `[...document.querySelectorAll("header a, header button")].filter((el) => {
           const r = el.getBoundingClientRect();
           return el.checkVisibility({ visibilityProperty: true }) && r.width > 1 && r.top < 70 &&
                  r.right > 0 && r.left < ${width} && r.right > ${width} + 0.5 &&
                  !el.closest("[inert], [aria-hidden='true']");
         }).map((el) => el.textContent.trim() || el.getAttribute("aria-label"))`,
      );
      expect(outside, `${width}px`).toEqual([]);
    }
  });

  it("başka kullanıcının oturumu silemez", async () => {
    const id = await seedChat(a, "A'nın sohbeti");
    await open(`/?s=${id}`, a);
    await press(headerDelete);
    // Onay açıkken tarayıcıdaki oturum B'ye geçer: sunucu sahipliği yeniden denetler.
    await page.setCookie(BASE, "session", b.token);
    await press(byText("Evet, sil"));
    await dialogShows("Bu sohbet bulunamadı");
    expect(await rows(id)).toBe(4);
  });

  it("oturum sunucuda sona ermişse bunu söyler, silmez", async () => {
    const id = await seedChat(a, "Süresi dolan");
    const c = await seedUser("c");
    const mine = await seedChat(c, "C'nin sohbeti");
    await open(`/?s=${mine}`, c);
    await press(headerDelete);
    await owner.query("DELETE FROM session WHERE user_id = $1", [c.id]);
    await press(byText("Evet, sil"));
    await dialogShows("Oturumun sona ermiş");
    expect(await rows(mine)).toBe(4);
    expect(await rows(id)).toBe(4);
  });

  it("oturum çerezi yoksa açık sohbetten silme girişe yönlendirir, silmez", async () => {
    const id = await seedChat(a, "Çerezsiz");
    await open(`/?s=${id}`, a);
    await press(headerDelete);
    await page.send("Network.clearBrowserCookies");
    await press(byText("Evet, sil"));
    // `proxy.ts` korumalı adrese çerezsiz isteği girişe çevirir; sohbet yerinde kalır.
    await until(async () => (await here()).startsWith("/giris?next="), "giriş sayfası");
    expect(await rows(id)).toBe(4);
  });

  it("veritabanı hatasında mesaj gösterir, yeniden denenince siler", async () => {
    const id = await seedChat(a, "Hatalı silme");
    await owner.query(
      `CREATE OR REPLACE FUNCTION e2e_block_chat_delete() RETURNS trigger LANGUAGE plpgsql
         AS $$ BEGIN RAISE EXCEPTION 'e2e'; END $$`,
    );
    await owner.query(
      `CREATE TRIGGER e2e_block_chat_delete BEFORE DELETE ON conversation FOR EACH ROW
         WHEN (OLD.id = '${id}') EXECUTE FUNCTION e2e_block_chat_delete()`,
    );
    await open(`/?s=${id}`, a, 390, "dark");
    await press(headerDelete);
    await press(byText("Evet, sil"));
    await dialogShows("Sohbet silinemedi");
    await expectFits();
    await shot("sohbet-hata-390-dark");
    expect(await rows(id)).toBe(4);

    await owner.query("DROP TRIGGER e2e_block_chat_delete ON conversation");
    await press(byText("Evet, sil"));
    await until(async () => (await here()) === "/", "ana sayfa");
    expect(await rows(id)).toBe(0);
  });
});
