/**
 * Açılır yüzeyler (karar 0397), gerçek başsız Chrome (CDP): Kütüphane paneli ve paylaşım kartı.
 * Taşma, satır yüksekliği, ikon boyu, çöp simgesi rengi, klavye gezinmesi, Escape, dışarı tıklama ve
 * odak iadesi. Yalnız izole yerel veritabanında koşar.
 *
 *   E2E_BASE_URL=http://localhost:3459 pnpm --filter @arilla/web test:e2e menus
 *
 * Sunucu `PRODUCT_ACCESS=open`, `CHAT_DISCOVERY_ENABLED=true`, `CHAT_SHARE_ENABLED=true`,
 * `CHAT_SHARE_USERS=*` ile çalışmalı.
 */
import { generateRawToken, hashToken } from "@arilla/core";
import { rejectAll, serializeConsent } from "@arilla/core/cookie-consent";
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
const TAG = `menu-${Date.now().toString(36)}`;
const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let browser: Browser;
let page: CdpPage;
let userId: number;
let chatId: string;

async function until(expression: string, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await page.evaluate<boolean>(`Boolean(${expression})`).catch(() => false)) return;
    await wait(150);
  }
  throw new Error(`zaman aşımı: ${what}`);
}

const visible = (selector: string, test: string) =>
  `[...document.querySelectorAll('${selector}')].find((b) => b.getClientRects().length && (${test}))`;
const LIBRARY = visible(
  'header button[aria-haspopup="dialog"]',
  "b.textContent.includes('Kütüphane')",
);
const SHARE = visible("header button", "b.getAttribute('aria-label') === 'Sohbeti paylaş'");
const PANEL = `document.querySelector('header [role="dialog"][aria-labelledby], [role="dialog"][aria-modal="true"][aria-labelledby]')`;
const CARD = `[...document.querySelectorAll('[role="status"]')].find((e) => e.querySelector('input, button'))`;
const TRASH = `document.querySelector('button[aria-label^="Sohbeti sil:"]')`;

async function openWith(trigger: string, surface: string): Promise<void> {
  await until(
    `(() => { const el = ${trigger}; return el && Object.keys(el).some((k) => k.startsWith("__reactProps")); })()`,
    "tetikleyici",
  );
  await page.evaluate(`(() => { const el = ${trigger}; el.focus(); el.click(); })()`);
  await until(surface, "yüzey");
}

const box = (surface: string) =>
  page.evaluate<{ left: number; right: number; bottom: number; vw: number; vh: number }>(
    `(() => { const r = (${surface}).getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom, vw: document.documentElement.clientWidth, vh: innerHeight }; })()`,
  );
const token = (name: string) =>
  page.evaluate<string>(
    `(() => { const e = document.createElement("i"); e.style.color = "var(${name})"; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; })()`,
  );
const trashColor = () => page.evaluate<string>(`getComputedStyle(${TRASH}).color`);
const focusIs = (expression: string) =>
  page.evaluate<boolean>(`document.activeElement === (${expression})`);

async function mouse(type: string, x: number, y: number): Promise<void> {
  await page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
}

describe.skipIf(!CHROME)("açılır yüzeyler (tarayıcı)", () => {
  beforeAll(async () => {
    const insert = async (sql: string, values: unknown[]) =>
      (await owner.query(sql, values)).rows[0].id;
    userId = Number(
      await insert("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
        `${TAG}@example.test`,
      ]),
    );
    const session = generateRawToken();
    await owner.query(
      "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')",
      [userId, hashToken(session)],
    );
    for (const title of ["Kablosuz kulaklık arıyorum, bütçem 3.000 TL civarında", "Sırt çantası"]) {
      const id = await insert(
        "INSERT INTO conversation (user_id, title, message_count) VALUES ($1, $2, 2) RETURNING id",
        [userId, title],
      );
      await owner.query(
        `INSERT INTO chat_message (conversation_id, seq, role, kind, content)
         VALUES ($1, 1, 'user', 'text', 'Kulaklık'), ($1, 2, 'assistant', 'notice', 'Deneme yanıtı.')`,
        [id],
      );
      chatId ??= id;
    }
    browser = await Browser.launch(CHROME as string);
    page = await browser.newPage();
    await page.setCookie(BASE, "session", session);
    await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
  });

  afterAll(async () => {
    await owner.query("DELETE FROM app_user WHERE id = $1", [userId]);
    await browser?.close();
    await owner.end();
  });

  for (const width of [320, 390, 1440]) {
    for (const scheme of ["light", "dark"] as const) {
      const key = `${width} ${scheme}`;
      const size = { width, height: width === 1440 ? 900 : 700, touch: width < 640 };

      it(`${key}: Kütüphane paneli`, async () => {
        await page.setViewport(size);
        await page.setColorScheme(scheme);
        await page.goto(`${BASE}/gecmis`);
        await openWith(LIBRARY, TRASH);
        const rect = await box(PANEL);
        expect(rect.left).toBeGreaterThanOrEqual(12);
        expect(rect.right).toBeLessThanOrEqual(rect.vw - 12);
        expect(rect.bottom).toBeLessThanOrEqual(rect.vh);
        expect(
          await page.evaluate<number>(`parseFloat(getComputedStyle(${PANEL}).borderTopLeftRadius)`),
        ).toBe(20);
        const rows = await page.evaluate<{ h: number; icons: number[] }[]>(
          `[...(${PANEL}).querySelectorAll("li")].map((li) => ({ h: li.querySelector("a").getBoundingClientRect().height,
             icons: [...li.querySelectorAll("svg")].map((s) => Math.round(s.getBoundingClientRect().width)) }))`,
        );
        expect(rows).toHaveLength(2);
        for (const row of rows) {
          expect(row.h).toBeGreaterThanOrEqual(44);
          expect(new Set(row.icons)).toEqual(new Set([20]));
        }
        expect(await trashColor()).toBe(await token("--ink-muted"));

        // Klavye: Tab ile çöp düğmesine gelinir, o anda uyarı rengindedir.
        let reached = false;
        for (let i = 0; i < 12 && !reached; i++) {
          await page.press("Tab");
          reached = await focusIs(TRASH);
          expect(await page.evaluate<boolean>(`(${PANEL}).contains(document.activeElement)`)).toBe(
            true,
          );
        }
        expect(reached).toBe(true);
        expect(await trashColor()).toBe(await token("--alert"));

        await page.press("Escape");
        await until(`!${TRASH}`, "Escape");
        expect(await focusIs(LIBRARY)).toBe(true);

        // Dışarı tıklama kapatır.
        await openWith(LIBRARY, TRASH);
        await mouse("mousePressed", 6, size.height - 6);
        await mouse("mouseReleased", 6, size.height - 6);
        await until(`!${TRASH}`, "dışarı tıklama");
      });

      it(`${key}: paylaşım kartı`, async () => {
        await page.setViewport(size);
        await page.setColorScheme(scheme);
        await page.goto(`${BASE}/?s=${chatId}`);
        await openWith(SHARE, CARD);
        await until(`(${CARD}).querySelector("button svg")`, "bağlantı");
        const rect = await box(CARD);
        expect(rect.left).toBeGreaterThanOrEqual(12);
        expect(rect.right).toBeLessThanOrEqual(rect.vw);
        expect(rect.bottom).toBeLessThanOrEqual(rect.vh);
        const rows = await page.evaluate<{ h: number; icon: number; x: number }[]>(
          `[...(${CARD}).querySelectorAll("button")].map((b) => ({ h: b.getBoundingClientRect().height,
             icon: Math.round(b.querySelector("svg").getBoundingClientRect().width), x: b.querySelector("svg").getBoundingClientRect().x }))`,
        );
        expect(rows.length).toBeGreaterThanOrEqual(2);
        for (const row of rows) {
          expect(row.h).toBeGreaterThanOrEqual(44);
          expect(row.icon).toBe(20);
          expect(Math.abs(row.x - (rows[0]?.x ?? 0))).toBeLessThan(1);
        }

        // Kartın içinden Escape ve "Kapat": odak açan düğmeye döner.
        for (const how of ["Escape", "Kapat"] as const) {
          await page.evaluate(`[...(${CARD}).querySelectorAll("button")].at(-1).focus()`);
          if (how === "Escape") await page.press("Escape");
          else await page.evaluate("document.activeElement.click()");
          await until(`!(${CARD})`, how);
          expect(await focusIs(SHARE), how).toBe(true);
          await openWith(SHARE, CARD);
          await until(`(${CARD}).querySelector("button svg")`, "bağlantı");
        }

        // Odak kartın dışındaysa Escape onu taşımaz.
        await page.evaluate("document.querySelector('textarea').focus()");
        await page.press("Escape");
        await until(`!(${CARD})`, "dış odak");
        expect(await focusIs("document.querySelector('textarea')")).toBe(true);
      });
    }
  }

  it("fareyle üzerine gelince çöp kırmızı; dokunmatikte nötr kalır", async () => {
    await page.setColorScheme("light");
    for (const touch of [false, true]) {
      await page.setViewport({ width: touch ? 390 : 1440, height: 800, touch });
      await page.goto(`${BASE}/gecmis`);
      await openWith(LIBRARY, TRASH);
      const at = await page.evaluate<{ x: number; y: number; hover: boolean }>(
        `(() => { const r = ${TRASH}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, hover: matchMedia("(hover: hover)").matches }; })()`,
      );
      await mouse("mouseMoved", at.x, at.y);
      await wait(200);
      expect(at.hover, `touch=${touch}`).toBe(!touch);
      expect(await trashColor(), `touch=${touch}`).toBe(
        await token(touch ? "--ink-muted" : "--alert"),
      );
    }
  });
});
