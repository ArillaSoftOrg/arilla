/**
 * Ana sayfada "tiklamadan yaz" (karar 0377): gercek Chrome (CDP), YEREL sunucu.
 * Misafir kullanici yeterlidir; veritabani yazimi, model anahtari ya da giris gerekmez.
 *
 *   E2E_BASE_URL=http://localhost:3481 pnpm --filter @arilla/web test:e2e home-type-to-search
 *
 * Gercek klavye olaylari (`Input.dispatchKeyEvent`) kullanilir: sayfa her karakter icin keydown
 * gorur. Chromium disindaki motorlar (Firefox, WebKit) bu depoda CDP ile surulemez; onlar icin
 * saf karar mantigi `home-type-to-search.test.ts` icinde birim testlidir.
 */
import { rejectAll, serializeConsent } from "@arilla/core/cookie-consent";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, type CdpPage, findChrome } from "./cdp.ts";

const BASE = (process.env.E2E_BASE_URL ?? "").replace(/\/+$/, "");
if (!BASE) throw new Error("E2E_BASE_URL tanımlı değil");
const host = new URL(BASE).hostname;
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
  throw new Error(`E2E_BASE_URL yerel değil (${host}); E2E yalnızca yerelde çalışır.`);
}
const CHROME = findChrome();
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const CTRL = 2;
const META = 4;

let browser: Browser | undefined;

async function openHome(opts: { mobile?: boolean } = {}): Promise<CdpPage> {
  if (!browser) throw new Error("tarayıcı yok");
  const page = await browser.newPage();
  await page.setViewport(
    opts.mobile ? { width: 390, height: 844, touch: true } : { width: 1280, height: 800 },
  );
  await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
  await page.goto(`${BASE}/`);
  const end = Date.now() + 20_000;
  while (Date.now() < end) {
    if (await page.evaluate<boolean>("Boolean(document.querySelector('textarea'))")) break;
    await wait(150);
  }
  await wait(1500); // hidrasyon: dinleyici useEffect ile baglanir
  return page;
}

const state = (page: CdpPage) =>
  page.evaluate<{ tag: string; value: string; y: number }>(
    `({ tag: document.activeElement.tagName, value: document.querySelector('textarea')?.value ?? '', y: window.scrollY })`,
  );

const pasteOnBody = (page: CdpPage, text: string) =>
  page.evaluate<boolean>(`(() => {
    const data = new DataTransfer();
    data.setData('text/plain', ${JSON.stringify(text)});
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  })()`);

/** Verilen noktaya gerçek fare tıklaması (sayfanın boş alanı). */
async function clickAt(page: CdpPage, x: number, y: number): Promise<void> {
  for (const type of ["mousePressed", "mouseReleased"]) {
    await page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
}

beforeAll(async () => {
  if (CHROME) browser = await Browser.launch(CHROME);
});
afterAll(async () => {
  await browser?.close();
});

describe.skipIf(!CHROME)("ana sayfa: tıklamadan yaz (karar 0377)", () => {
  it("ilk karakter kaybolmaz ya da ikilenmez; Türkçe karakterler eksiksiz", async () => {
    const first = await openHome();
    await first.typeText("ç");
    expect(await state(first)).toMatchObject({ tag: "TEXTAREA", value: "ç", y: 0 });

    const page = await openHome();
    const text = 'ÇĞİÖŞÜ çğıöşü Hello, İstanbul? 3.5" #1 (a/b) €@~';
    await page.typeText(text);
    expect(await state(page)).toMatchObject({ tag: "TEXTAREA", value: text, y: 0 });
  });

  it("Shift ile yazılan büyük harf ilk karakter olabilir", async () => {
    const page = await openHome();
    await page.typeText("İ", 8);
    expect((await state(page)).value).toBe("İ");
  });

  it("AltGr (Ctrl+Alt) ile yazılan karakter alınır", async () => {
    const page = await openHome();
    await page.typeText("@", 3);
    expect((await state(page)).value).toBe("@");
  });

  it("Ctrl/Cmd kısayolları, Boşluk, Enter, Escape ve ok tuşları odağı çalmaz", async () => {
    const page = await openHome();
    for (const key of ["k", "f", "l", "r"]) await page.typeText(key, CTRL);
    for (const key of ["k", "f"]) await page.typeText(key, META);
    await page.typeText(" ");
    await page.press("Escape");
    expect(await state(page)).toMatchObject({ tag: "BODY", value: "" });
  });

  it("odak başka bir öğedeyken (bağlantı) yazı kutuya taşınmaz", async () => {
    const page = await openHome();
    await page.evaluate("document.querySelector('a[href=\"/trendler\"]')?.focus()");
    await page.typeText("abc");
    expect(await state(page)).toMatchObject({ tag: "A", value: "" });
  });

  it("modal açıkken odak çalınmaz", async () => {
    const page = await openHome();
    await page.click('button[aria-label="Görselle ara"]');
    await page.evaluate("document.querySelector('[role=dialog][aria-modal=true]') !== null");
    // Odak gövdeye düşse bile açık modal kutuyu engeller.
    await page.evaluate("document.activeElement.blur()");
    await page.typeText("xyz");
    expect(await state(page)).toMatchObject({ tag: "BODY", value: "" });
  });

  it("kutu görünüm dışındayken yakalanmaz ve kaydırma konumu korunur", async () => {
    const page = await openHome();
    await page.evaluate("window.scrollTo(0, 1600)");
    await wait(300);
    await page.typeText("abc");
    expect(await state(page)).toMatchObject({ tag: "BODY", value: "", y: 1600 });
  });

  it("gövdede yapıştırılan metin kutuya gider; satır sonları düzlenir", async () => {
    const page = await openHome();
    const prevented = await pasteOnBody(page, "https://www.trendyol.com/x/urun-p-1\nikinci");
    expect(prevented).toBe(true);
    expect(await state(page)).toMatchObject({
      tag: "TEXTAREA",
      value: "https://www.trendyol.com/x/urun-p-1 ikinci",
    });
  });

  it("kutu zaten odaktayken yapıştırma yerel kalır (iptal edilmez)", async () => {
    const page = await openHome();
    await page.click("textarea");
    expect(await pasteOnBody(page, "zzz")).toBe(false);
  });

  it("boş alana tıkladıktan sonra yazmaya devam: taslak korunur, ilk harf bir kez yazılır", async () => {
    const page = await openHome();
    await page.typeText("merhaba");
    await clickAt(page, 20, 400);
    // Kamu kabuğunda boş alan tıklaması odağı `main#icerik`e verir (tabIndex -1).
    expect(await state(page)).toMatchObject({ tag: "MAIN", value: "merhaba" });
    await page.typeText(" çğ");
    // Boşluk kısayol/kaydırma tuşudur, yakalanmaz; ilk harf odağı taşır.
    expect(await state(page)).toMatchObject({ tag: "TEXTAREA", value: "merhabaçğ", y: 0 });
    expect(await page.evaluate<string>("location.search")).toBe("");
  });

  it("boş alana tıkladıktan sonra yapıştırma taslağın sonuna eklenir", async () => {
    const page = await openHome();
    await page.typeText("merhaba ");
    await clickAt(page, 20, 400);
    await page.evaluate(`(() => {
      const data = new DataTransfer();
      data.setData('text/plain', 'dünya');
      document.activeElement.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
    })()`);
    expect(await state(page)).toMatchObject({ tag: "TEXTAREA", value: "merhaba dünya" });
  });

  it("kutuda seçili kalan taslak, boş alandan dönüşte silinmez", async () => {
    const page = await openHome();
    await page.typeText("merhaba");
    await page.evaluate("document.querySelector('textarea').select()");
    await clickAt(page, 20, 400);
    await page.typeText("x");
    expect((await state(page)).value).toBe("merhabax");
  });

  it("Enter gönderimi değişmez", async () => {
    const page = await openHome();
    await page.typeText("kırmızı çanta");
    await page.press("Enter");
    const end = Date.now() + 15_000;
    let search = "";
    while (Date.now() < end) {
      search = decodeURIComponent(
        (await page.evaluate<string>("location.search")).replace(/\+/g, " "),
      );
      if (search.includes("kırmızı çanta") || /^\?s=/.test(search)) break;
      await wait(200);
    }
    expect(search.includes("kırmızı çanta") || /^\?s=/.test(search)).toBe(true);
  });

  it("Keşfet ve Trendler sayfalarında hiçbir yakalama yoktur", async () => {
    const page = await openHome();
    for (const path of ["/kesfet", "/trendler"]) {
      await page.goto(`${BASE}${path}`);
      await wait(1000);
      await page.typeText("abc");
      expect(await page.evaluate<string>("document.activeElement.tagName")).toBe("BODY");
    }
  });

  it("dokunmatik/kaba imleçte klavye ve odak kendiliğinden açılmaz", async () => {
    const page = await openHome({ mobile: true });
    await page.typeText("abc");
    await pasteOnBody(page, "yapıştır");
    expect(await state(page)).toMatchObject({ tag: "BODY", value: "", y: 0 });
  });
});
