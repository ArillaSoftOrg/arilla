/**
 * Dokunma alanları ve arama kutusu odağı (PR 10b) — gerçek başsız Chrome (CDP) + gerçek sunucu.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3455 E2E_SHOT_DIR=/yol \
 *     pnpm --filter @arilla/web test:e2e touch-targets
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

/** Sayfa -> telefonda 44 px olması gereken, tek başına duran öğeler. */
const TARGETS: Record<string, string> = {
  "/iletisim": "footer a, footer button, header a[href^='/giris']",
  "/giris/eposta": "a[class*='legal'], summary",
  "/giris/kayit": "a[class*='legal']:not(p)",
  "/fiyati-dusenler/elektronik": "a[class*='viewAll']",
  "/nasil-calisir": "a[class*='helpLink']",
  "/hesap-silme": "a[class*='homeLink']",
  "/cerez": "label[class*='categoryTitle']",
};

let browser: Browser;
let page: CdpPage;

async function open(path: string) {
  await page.goto(`${BASE}${path}`);
  await sleep(900);
}

async function shot(name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(), "base64"));
}

/** Görünen hedeflerin yüksekliği (görünmez `::after` genişletmesi dahil). */
const heights = (selector: string) =>
  page.evaluate<{ count: number; small: string[] }>(`(() => {
    const list = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .filter((e) => e.getBoundingClientRect().width > 2);
    const small = list.map((e) => {
      const after = getComputedStyle(e, "::after");
      const extra = after.content !== "none" && after.position === "absolute" ? parseFloat(after.height) : 0;
      return [e.textContent.trim().slice(0, 30), Math.max(e.getBoundingClientRect().height, extra || 0)];
    }).filter(([, h]) => h < 43.5).map(([t, h]) => t + " " + Math.round(h));
    return { count: list.length, small };
  })()`);

const ring = () =>
  page.evaluate<{ focused: boolean; style: string }>(`(() => {
    const textarea = document.querySelector("#icerik form textarea");
    return { focused: document.activeElement === textarea,
      style: getComputedStyle(textarea.form).outlineStyle };
  })()`);

async function click(selector: string, dx = 0.5) {
  const point = await page.evaluate<{ x: number; y: number }>(`(() => {
    const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return { x: r.left + (${dx} < 1 ? r.width * ${dx} : ${dx}), y: r.top + r.height / 2 };
  })()`);
  for (const type of ["mousePressed", "mouseReleased"]) {
    await page.send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
  }
}

describe.skipIf(!BASE || !CHROME)("dokunma alanları ve odak", () => {
  beforeAll(async () => {
    browser = await Browser.launch(CHROME as string);
    page = await browser.newPage();
    await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
  });
  afterAll(async () => {
    await browser?.close();
  });

  for (const width of [320, 390]) {
    for (const scheme of ["light", "dark"] as const) {
      it(`44 px hedefler: ${width} px, ${scheme}`, async () => {
        await page.setViewport({ width, height: 844, touch: true });
        await page.setColorScheme(scheme);
        for (const [path, selector] of Object.entries(TARGETS)) {
          await open(path);
          const result = await heights(selector);
          expect(result.count, `${path}: hedef bulunamadı`).toBeGreaterThan(0);
          expect(result.small, path).toEqual([]);
          expect(
            await page.evaluate(
              "document.documentElement.scrollWidth - document.documentElement.clientWidth",
            ),
            path,
          ).toBe(0);
          await shot(`${path.slice(1).replaceAll("/", "-")}-${width}-${scheme}`);
        }
      }, 120_000);
    }
  }

  for (const [width, height] of [
    [320, 800],
    [390, 844],
    [640, 450],
    [1440, 900],
  ] as const) {
    for (const scheme of ["light", "dark"] as const) {
      it(`arama kutusu halkası yalnız klavyede: ${width} px, ${scheme}`, async () => {
        await page.setViewport({ width, height, touch: width < 600 });
        await page.setColorScheme(scheme);
        await open("/");
        for (let i = 0; i < 12 && !(await ring()).focused; i++) await page.press("Tab");
        await sleep(300);
        expect(await ring()).toEqual({ focused: true, style: "solid" });
        await shot(`arama-klavye-${width}-${scheme}`);

        await click("#icerik form textarea");
        await sleep(300);
        expect(await ring(), "fare").toEqual({ focused: true, style: "none" });
        await shot(`arama-fare-${width}-${scheme}`);

        await page.evaluate("document.activeElement.blur()");
        await click("#icerik form", 6); // kutunun iç boşluğu
        await sleep(300);
        expect(await ring(), "iç boşluk").toEqual({ focused: true, style: "none" });
      }, 60_000);
    }
  }
});
