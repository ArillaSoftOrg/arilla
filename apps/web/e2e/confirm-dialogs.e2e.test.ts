/**
 * Onay pencereleri (karar 0395), gerçek başsız Chrome (CDP): ilk odak, Escape, Tab, kaydırma
 * kilidi, işlem sürerken kapanmama, küçülen görünür alan (mobil klavye), dokunma hedefi, düğme
 * düzeni ve renk. Yalnız izole yerel veritabanında koşar.
 *
 *   E2E_BASE_URL=http://localhost:3459 pnpm --filter @arilla/web test:e2e confirm-dialogs
 *
 * Sunucu aynı yerel veritabanıyla, `PRODUCT_ACCESS=open` ve `CHAT_DISCOVERY_ENABLED=true` çalışmalı.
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
const TAG = `onay-${Date.now().toString(36)}`;
const owner = createDatabase(requireLocal("DATABASE_URL_OWNER")).$client;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let browser: Browser;
let page: CdpPage;
let userId: number;
let chatId: string;

const insert = async (sql: string, values: unknown[]) =>
  (await owner.query(sql, values)).rows[0].id;

async function until(expression: string, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await page.evaluate<boolean>(`Boolean(${expression})`).catch(() => false)) return;
    await wait(150);
  }
  throw new Error(`zaman aşımı: ${what}`);
}

const DIALOG = `document.querySelector("dialog[open]")`;
const submit = `document.querySelector('dialog[open] button[type="submit"]')`;
const focused = () =>
  page.evaluate<string>(
    "(document.activeElement.getAttribute('aria-label') || document.activeElement.textContent || '').trim()",
  );
const inside = () => page.evaluate<boolean>(`Boolean(${DIALOG}?.contains(document.activeElement))`);

interface Flow {
  name: string;
  path: () => string;
  trigger: string;
  confirm: string;
  tone: "--alert" | "--accent";
  /** İşlemin beklediği satır kilidi: sunucu eylemi bu sırada dönmez. */
  lock: () => string;
}

const byText = (text: string) =>
  `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(text)} && b.getClientRects().length)`;

const FLOWS: Flow[] = [
  {
    name: "sohbet silme",
    path: () => `/?s=${chatId}`,
    trigger: byText("Sohbeti sil"),
    confirm: "Sohbeti sil",
    tone: "--alert",
    lock: () => `SELECT 1 FROM conversation WHERE user_id = ${userId} FOR UPDATE`,
  },
  {
    name: "geçmiş silme",
    path: () => "/gecmis",
    trigger: byText("Geçmişi sil"),
    confirm: "Geçmişi sil",
    tone: "--alert",
    lock: () => `SELECT 1 FROM product_view WHERE user_id = ${userId} FOR UPDATE`,
  },
  {
    name: "hesap silme",
    path: () => "/hesap/sifre",
    trigger: byText("Hesabı sil"),
    confirm: "Hesabımı sil",
    tone: "--alert",
    lock: () => `SELECT 1 FROM app_user WHERE id = ${userId} FOR UPDATE`,
  },
  {
    name: "tüm oturumlar",
    path: () => "/hesap/oturumlar",
    trigger: byText("Tüm oturumları sonlandır"),
    confirm: "Bu cihaz dahil çıkış yap",
    tone: "--accent",
    lock: () => `SELECT 1 FROM session WHERE user_id = ${userId} FOR UPDATE`,
  },
];

async function openDialog(flow: Flow): Promise<void> {
  await page.goto(`${BASE}${flow.path()}`);
  await until(
    `(() => { const el = ${flow.trigger}; return el && !el.disabled && Object.keys(el).some((k) => k.startsWith("__reactProps")); })()`,
    `tetikleyici: ${flow.name}`,
  );
  await page.evaluate(`(() => { const el = ${flow.trigger}; el.focus(); el.click(); })()`);
  await until(DIALOG, `pencere: ${flow.name}`);
}

const layout = () =>
  page.evaluate<{
    buttons: { text: string; x: number; y: number; w: number; h: number; bg: string }[];
    fits: boolean;
  }>(`(() => {
    const d = ${DIALOG}; const r = d.getBoundingClientRect();
    return {
      buttons: [...d.querySelectorAll("button, a")].map((b) => { const q = b.getBoundingClientRect();
        return { text: b.textContent.trim(), x: q.x, y: q.y, w: q.width, h: q.height, bg: getComputedStyle(b).backgroundColor }; }),
      fits: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight &&
        document.documentElement.scrollWidth <= innerWidth,
    };
  })()`);

const token = (name: string) =>
  page.evaluate<string>(
    `(() => { const e = document.createElement("i"); e.style.color = "var(${name})"; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; })()`,
  );

describe.skipIf(!CHROME)("onay pencereleri (tarayıcı)", () => {
  beforeAll(async () => {
    userId = Number(
      await insert("INSERT INTO app_user (email) VALUES ($1) RETURNING id", [
        `${TAG}@example.test`,
      ]),
    );
    const session = generateRawToken();
    const addSession = (value: string) =>
      owner.query(
        "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')",
        [userId, hashToken(value)],
      );
    await addSession(session);
    await addSession(generateRawToken());
    const product = await insert(
      "INSERT INTO product (slug, title, publication_state) VALUES ($1, 'Onay ürünü', 'published') RETURNING id",
      [`${TAG}-urun`],
    );
    await owner.query(
      "INSERT INTO product_view (user_id, session_id, product_id) VALUES ($1, 'account', $2)",
      [userId, product],
    );
    chatId = await insert(
      "INSERT INTO conversation (user_id, title, message_count) VALUES ($1, 'Kablosuz kulaklık arıyorum, bütçem 3.000 TL', 2) RETURNING id",
      [userId],
    );
    await owner.query(
      `INSERT INTO chat_message (conversation_id, seq, role, kind, content)
       VALUES ($1, 1, 'user', 'text', 'Kulaklık'), ($1, 2, 'assistant', 'notice', 'Deneme yanıtı.')`,
      [chatId],
    );
    browser = await Browser.launch(CHROME as string);
    page = await browser.newPage();
    await page.setCookie(BASE, "session", session);
    await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
  });

  afterAll(async () => {
    await owner.query("DELETE FROM app_user WHERE id = $1", [userId]);
    await owner.query("DELETE FROM product WHERE slug = $1", [`${TAG}-urun`]);
    await browser?.close();
    await owner.end();
  });

  for (const width of [320, 390, 1440]) {
    for (const scheme of ["light", "dark"] as const) {
      it(`${width} ${scheme}: odak, düzen, renk, kilit, Tab ve Escape`, async () => {
        await page.setViewport({ width, height: width === 1440 ? 900 : 700, touch: width < 640 });
        await page.setColorScheme(scheme);
        for (const flow of FLOWS) {
          const where = `${flow.name} ${width} ${scheme}`;
          await openDialog(flow);
          expect(await focused(), where).toBe("Vazgeç");
          expect(
            await page.evaluate<boolean>(
              `(() => { const d = ${DIALOG}; const id = (a) => document.getElementById(d.getAttribute(a))?.textContent;
                 return d.matches(":modal") && d.getAttribute("role") === "alertdialog" && !!id("aria-labelledby") && !!id("aria-describedby"); })()`,
            ),
            where,
          ).toBe(true);

          const { buttons, fits } = await layout();
          expect(fits, where).toBe(true);
          const [cancel, confirm] = buttons;
          expect([cancel?.text, confirm?.text], where).toEqual(["Vazgeç", flow.confirm]);
          for (const button of buttons) expect(button.h, where).toBeGreaterThanOrEqual(44);
          if (cancel && confirm) {
            // Sığıyorsa yan yana (Vazgeç solda), sığmıyorsa alt alta (Vazgeç üstte).
            if (Math.abs(cancel.y - confirm.y) < 1) {
              expect(cancel.x, where).toBeLessThan(confirm.x);
            } else {
              expect(cancel.y, where).toBeLessThan(confirm.y);
              expect(Math.round(cancel.w), where).toBe(Math.round(confirm.w));
            }
            expect(confirm.bg, where).toBe(await token(flow.tone));
            expect(confirm.bg, where).not.toBe(await token("--brand-action-bg"));
          }

          expect(await page.evaluate<string>("document.documentElement.style.overflow")).toBe(
            "hidden",
          );
          for (let i = 0; i < 4; i++) {
            await page.press("Tab", i % 2 === 1);
            // Tarayıcı çubuğuna çıkış (body) olabilir; arkadaki sayfaya odak gidemez.
            expect(
              (await inside()) ||
                (await page.evaluate<boolean>("document.activeElement === document.body")),
              where,
            ).toBe(true);
          }

          await page.press("Escape");
          await until(`!${DIALOG}`, `Escape: ${where}`);
          // Odak pencereyi açan düğmeye döner.
          expect(
            await page.evaluate<boolean>(`document.activeElement === (${flow.trigger})`),
            where,
          ).toBe(true);
          expect(await page.evaluate<string>("document.documentElement.style.overflow")).toBe("");
        }
      });
    }
  }

  it("görünür alan küçülünce (mobil klavye) pencere ve düğmeler ekranda kalır", async () => {
    await page.setColorScheme("light");
    for (const height of [640, 320]) {
      await page.setViewport({ width: 390, height, touch: true });
      for (const flow of FLOWS) {
        await openDialog(flow);
        expect((await layout()).fits, `${flow.name} ${height}`).toBe(true);
        await page.press("Escape");
        await until(`!${DIALOG}`, "kapanış");
      }
    }
  });

  it("işlem sürerken Escape kapatmaz; hata olunca odak Vazgeç'e döner", async () => {
    await page.setViewport({ width: 390, height: 700, touch: true });
    for (const flow of FLOWS) {
      await openDialog(flow);
      const client = await owner.connect();
      try {
        await client.query("BEGIN");
        await client.query(flow.lock());
        await page.evaluate(`${submit}.click()`);
        await until(`${submit}?.disabled`, `bekleme: ${flow.name}`);
        expect(await page.evaluate<string>(`${submit}.getAttribute("aria-busy")`)).toBe("true");
        for (let i = 0; i < 3; i++) await page.press("Escape");
        await wait(500);
        expect(await page.evaluate<boolean>(`Boolean(${DIALOG})`), flow.name).toBe(true);
        expect(await inside(), flow.name).toBe(true);
        // Bekleyen eylem iptal edilir: hiçbir şey silinmeden hata yolu görülür.
        await owner.query(
          `SELECT pg_cancel_backend(pid) FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        await until(`${DIALOG}?.querySelector('[role="alert"]')`, `hata: ${flow.name}`);
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
      expect(await focused(), flow.name).toBe("Vazgeç");
      await page.press("Escape");
      await until(`!${DIALOG}`, "kapanış");
    }
  });
});
