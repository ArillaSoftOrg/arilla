/**
 * Erişilebilirlik (PR 10a) — gerçek başsız Chrome (CDP) + gerçek sunucu. Herkese açık sayfalarda
 * başlık sırası, erişilebilir ad, taşma; giriş sayfalarında atlama bağlantısı ve sunucu
 * hatasında odak. Giriş denemeleri var olmayan `.invalid` adresiyle yapılır, veri yazmaz.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3455 E2E_SHOT_DIR=/yol \
 *     pnpm --filter @arilla/web test:e2e a11y
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rejectAll, serializeConsent } from "@arilla/core/cookie-consent";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, type CdpPage, findChrome } from "./cdp.ts";

const BASE = (process.env.E2E_BASE_URL ?? "").replace(/\/+$/, "");
if (BASE && !["localhost", "127.0.0.1", "[::1]"].includes(new URL(BASE).hostname)) {
  throw new Error("E2E yalnızca yerelde çalışır.");
}
const CHROME = findChrome();
const SHOTS = process.env.E2E_SHOT_DIR;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 640 px = 1280 px ekranda %200 yakınlaştırma; 320 px = %400.
const VIEWPORTS = [
  { width: 320, height: 800, touch: true },
  { width: 390, height: 844, touch: true },
  { width: 640, height: 450, touch: false },
  { width: 1440, height: 900, touch: false },
];
const AUTH = ["/giris", "/giris/eposta", "/giris/kayit", "/giris/sifre-unuttum", "/giris/telefon"];
const ROUTES = ["/", "/kesfet", "/trendler", "/iletisim", "/geri-bildirim", ...AUTH];

let browser: Browser;
let page: CdpPage;

async function until(expression: string, label: string, ms = 10_000) {
  const end = Date.now() + ms;
  while (!(await page.evaluate<boolean>(expression).catch(() => false))) {
    if (Date.now() > end) throw new Error(`beklenen durum gelmedi: ${label}`);
    await sleep(100);
  }
}

async function open(path: string) {
  await page.goto(`${BASE}${path}`);
  // Hidrasyon: React'in olayları bağlaması beklenir.
  await until("document.readyState === 'complete'", path);
  await sleep(600);
}

async function enter() {
  for (const type of ["keyDown", "keyUp"]) {
    await page.send("Input.dispatchKeyEvent", {
      type,
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
      ...(type === "keyDown" ? { text: "\r" } : {}),
    });
  }
}

async function shot(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(), "base64"));
}

/** Alanları doldurup gönder düğmesine basar; yerel doğrulamayı geçen değerler verilir. */
async function submit(values: Record<string, string>) {
  await page.evaluate(`(() => {
    const values = ${JSON.stringify(values)};
    const form = document.querySelector("input[name='email']").form;
    for (const [name, value] of Object.entries(values)) {
      const input = form.elements.namedItem(name);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    form.querySelector("button[type='submit']").click();
  })()`);
}

const focused = () =>
  page.evaluate<{ name: string; invalid: boolean; result: boolean; text: string }>(`(() => {
    const e = document.activeElement;
    const described = (e.getAttribute("aria-describedby") ?? "")
      .split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
    return {
      name: e.getAttribute("name") ?? e.tagName,
      invalid: e.getAttribute("aria-invalid") === "true",
      result: e.hasAttribute("data-form-result"),
      text: described || e.textContent.trim(),
    };
  })()`);

describe.skipIf(!BASE || !CHROME)("erişilebilirlik", () => {
  beforeAll(async () => {
    browser = await Browser.launch(CHROME as string);
    page = await browser.newPage();
    await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
  });
  afterAll(async () => {
    await browser?.close();
  });

  for (const scheme of ["light", "dark"] as const) {
    for (const viewport of VIEWPORTS) {
      it(`yapı ve taşma: ${viewport.width} px, ${scheme}`, async () => {
        await page.setViewport(viewport);
        await page.setColorScheme(scheme);
        for (const path of ROUTES) {
          await open(path);
          const facts = await page.evaluate<{
            h1: number;
            skips: string[];
            unnamed: string[];
            overflow: number;
          }>(`(() => {
            const levels = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")]
              .filter((h) => !h.closest("[hidden]")).map((h) => Number(h.tagName[1]));
            const skips = levels.slice(1).flatMap((l, i) => l > levels[i] + 1 ? ["h" + levels[i] + ">h" + l] : []);
            const unnamed = [...document.querySelectorAll("a[href],button,input:not([type=hidden]),select,textarea")]
              .filter((e) => e.getBoundingClientRect().width > 2 && !(e.getAttribute("aria-label") ||
                e.getAttribute("aria-labelledby") || e.textContent.trim() || e.labels?.length ||
                e.querySelector("img[alt]:not([alt=''])")))
              .map((e) => e.outerHTML.slice(0, 80));
            return { h1: document.querySelectorAll("h1").length, skips, unnamed,
              overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
          })()`);
          expect(facts, path).toEqual({ h1: 1, skips: [], unnamed: [], overflow: 0 });
          if (path.startsWith("/giris")) {
            await shot(`${path.slice(1).replaceAll("/", "-")}-${viewport.width}-${scheme}`);
          }
        }
      }, 120_000);
    }
  }

  it("giriş sayfaları: ilk Tab atlama bağlantısı, Enter odağı main'e taşır", async () => {
    await page.setViewport({ width: 390, height: 844, touch: true });
    for (const path of AUTH) {
      await open(path);
      await page.press("Tab");
      expect(await page.evaluate("document.activeElement.textContent"), path).toBe("İçeriğe geç");
      await sleep(300);
      if (path === "/giris/eposta") await shot("atlama-baglantisi");
      await enter();
      await until("document.activeElement?.id === 'icerik'", `${path}: main odağı`);
      expect(await page.evaluate("document.querySelectorAll('main').length"), path).toBe(1);
    }
  }, 60_000);

  it("alan hatasında odak alana gider ve hata metni alana bağlıdır", async () => {
    await open("/giris/sifre-unuttum");
    // Tarayıcı doğrulamasını geçer (noktasız alan adı), sunucu geçersiz sayar.
    await submit({ email: "deneme@yerel" });
    await until("document.activeElement?.getAttribute('aria-invalid') === 'true'", "e-posta odağı");
    const state = await focused();
    expect(state.name).toBe("email");
    expect(state.text.length).toBeGreaterThan(0);
    await shot("hata-alan-eposta");

    await open("/giris/kayit");
    await submit({ email: "yok@ornek.invalid", password: "aaaaaaaaaaaa" });
    await until("document.activeElement?.name === 'password'", "şifre odağı");
    expect((await focused()).invalid).toBe(true);
  }, 60_000);

  it("alan hatası yoksa odak uyarıya gider; aynı hata ikinci kez de taşır", async () => {
    await open("/giris/eposta");
    for (const attempt of [1, 2]) {
      await submit({ email: "yok@ornek.invalid", password: "yanlis-sifre-1" });
      await until("document.activeElement?.hasAttribute('data-form-result')", `uyarı ${attempt}`);
      expect((await focused()).text.length).toBeGreaterThan(0);
      await page.evaluate("document.activeElement.blur()");
    }
    await shot("hata-uyari");
  }, 60_000);
});
