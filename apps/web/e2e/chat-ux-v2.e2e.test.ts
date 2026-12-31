/**
 * Sohbet blok düzeni v2 (karar 0200): çalışan Next sunucusu + gerçek başsız Chrome (CDP).
 * Yalnızca YEREL veritabanı ve sunucu; model sahtedir. Sunucu
 * `CHAT_DISCOVERY_ENABLED=true CHAT_UX_V2=true PRODUCT_ACCESS=open` ile açılmalıdır.
 *
 *   E2E_BASE_URL=http://localhost:3332 DATABASE_URL_OWNER=<yerel> SESSION_SECRET=<aynı> \
 *     pnpm --filter @arilla/web test:e2e chat-ux-v2
 */
import {
  type ChatInterpreter,
  createConversation,
  generateRawToken,
  hashToken,
  processPendingTurn,
  submitUserMessage,
} from "@arilla/core";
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
const TAG = `uxv${Date.now().toString(36)}`;
const db = createDatabase(requireLocal("DATABASE_URL_OWNER"));
const client = db.$client;
const PRODUCT_COUNT = 40;
const MERCHANTS = 3;
const usage = { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let userId = 0;
let token = "";
let browser: Browser | undefined;
let page: CdpPage;
const merchantIds: number[] = [];
const productIds: number[] = [];

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await client.query(sql, params)).rows as T[];
}

function scripted(intent: Record<string, unknown>): ChatInterpreter {
  return {
    modelVersion: "e2e-fake",
    async interpret() {
      return {
        value: {
          action: "search",
          message: "Aşağıda arıyorum.",
          question: null,
          intent: { reset: false, clear: false, remove: [], ...intent },
        },
        usage,
        modelVersion: "e2e-fake",
      };
    },
  };
}

async function seedCatalog(): Promise<void> {
  for (let m = 0; m < MERCHANTS; m++) {
    const row = await q<{ id: string }>(
      `INSERT INTO merchant (slug, name, domain, source_type, trust_score)
       VALUES ($1, $2, $3, 'xml_feed', 80) RETURNING id`,
      [`${TAG}-m${m}`, `Mağaza ${m + 1}`, `${TAG}-m${m}.test`],
    );
    merchantIds.push(Number(row[0]?.id));
  }
  for (let i = 0; i < PRODUCT_COUNT; i++) {
    const price = 10_000 + i * 500;
    const product = await q<{ id: string }>(
      `INSERT INTO product (slug, title, min_price, primary_image_url, offer_count)
       VALUES ($1, $2, $3, $4, 1) RETURNING id`,
      [`${TAG}-p${i}`, `${TAG} lamba modeli ${i}`, price, `https://img.test/${TAG}/${i}.jpg`],
    );
    const productId = Number(product[0]?.id);
    productIds.push(productId);
    await q(
      `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, in_stock)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
      [
        merchantIds[i % MERCHANTS],
        productId,
        `${TAG}-o${i}`,
        `https://${TAG}-m${i % MERCHANTS}.test/${i}`,
        `${TAG} lamba modeli ${i}`,
        price,
      ],
    );
  }
}

/** İki aramalı sohbet: ilk arama ürünlü (seq 2), ikinci arama ürünsüz (seq 4, en yeni). */
async function twoSearchConversation(): Promise<string> {
  const created = await createConversation(db, { userId, message: `${TAG} lamba` });
  if (created.status !== "created") throw new Error(created.status);
  const id = created.conversationId;
  const first = await processPendingTurn(db, {
    userId,
    conversationId: id,
    interpreter: scripted({ query: `${TAG} lamba` }),
  });
  if (first.status !== "answered") throw new Error(`ilk tur: ${first.status}`);
  const sent = await submitUserMessage(db, {
    userId,
    conversationId: id,
    request: { kind: "text", text: `${TAG}zz bambaşka` },
  });
  if (sent.status !== "queued") throw new Error(`ikinci mesaj: ${sent.status}`);
  const second = await processPendingTurn(db, {
    userId,
    conversationId: id,
    interpreter: scripted({ reset: true, query: `${TAG}zz bambaşka` }),
  });
  if (second.status !== "answered") throw new Error(`ikinci tur: ${second.status}`);
  return id;
}

async function oneSearchConversation(): Promise<string> {
  const created = await createConversation(db, { userId, message: `${TAG} lamba` });
  if (created.status !== "created") throw new Error(created.status);
  const first = await processPendingTurn(db, {
    userId,
    conversationId: created.conversationId,
    interpreter: scripted({ query: `${TAG} lamba` }),
  });
  if (first.status !== "answered") throw new Error(`ilk tur: ${first.status}`);
  return created.conversationId;
}

const cardCount = () =>
  page.evaluate<number>(
    `new Set([...document.querySelectorAll('a[href^="/urun/"]')].map((a) => a.getAttribute('href'))).size`,
  );
/** Sonuç ızgarasının önizleme durumu (karar 0282). */
const previewState = () =>
  page.evaluate<{ total: number; inert: number; firstInert: boolean; buttons: string[] }>(`(() => {
    const cards = [...document.querySelectorAll('li[data-result-card]')];
    return {
      total: cards.length,
      inert: cards.filter((li) => li.inert).length,
      firstInert: cards[0]?.inert ?? true,
      buttons: [...document.querySelectorAll('button[aria-expanded]')]
        .map((b) => b.textContent.trim())
        .filter((t) => t.includes('sonucu gör')),
    };
  })()`);
const textOf = (selector: string) =>
  page.evaluate<string>(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ''`);
const buttonByText = (text: string) =>
  page.evaluate<boolean>(`(() => {
    const el = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(${JSON.stringify(text)}));
    if (!el) return false;
    el.click();
    return true;
  })()`);
async function until(check: () => Promise<boolean>, what: string, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await wait(200);
  }
  const tail = await page.evaluate<string>("document.body.innerText.slice(-500)");
  throw new Error(`zaman aşımı: ${what} :: ${tail}`);
}
async function open(path: string): Promise<void> {
  await page.goto(`${BASE}${path}`);
  await wait(3500);
}

beforeAll(async () => {
  if (!CHROME) return;
  const user = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ($1, 'user') RETURNING id",
    [`${TAG}@test.local`],
  );
  userId = Number(user[0]?.id);
  token = generateRawToken();
  await q(
    "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '2 hours')",
    [userId, hashToken(token)],
  );
  await seedCatalog();
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.setCookie(BASE, "session", token);
  await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
});

afterAll(async () => {
  await browser?.close();
  if (productIds.length > 0) {
    await q("DELETE FROM offer WHERE product_id = ANY($1)", [productIds]);
    await q("DELETE FROM product WHERE id = ANY($1)", [productIds]);
  }
  if (merchantIds.length > 0) await q("DELETE FROM merchant WHERE id = ANY($1)", [merchantIds]);
  if (userId) {
    await q("DELETE FROM api_usage WHERE user_id = $1", [userId]);
    await q("DELETE FROM app_user WHERE id = $1", [userId]);
  }
  await client.end();
});

describe.skipIf(!CHROME)("sohbet blok düzeni v2 (gerçek Chrome)", () => {
  for (const viewport of [
    { name: "masaüstü", width: 1280, height: 900 },
    { name: "mobil", width: 390, height: 800 },
  ]) {
    it(`${viewport.name}: özet satırı, tek ızgarada 30 kart, kompakt önizleme 'Tüm 30 sonucu gör' ile yerinde açılır`, async () => {
      const id = await oneSearchConversation();
      await page.setViewport({ width: viewport.width, height: viewport.height });
      await open(`/sohbet/${id}`);

      // Özet: gerçek veriden (40 üründen en fazla 30 gösterilir, 3 mağaza).
      const summary = await textOf("p[aria-label='Sonuç özeti']");
      expect(summary).toContain("30 ürün");
      expect(summary).not.toContain("mağazadan");

      // Karar 0251 §6: olgusal değerlendirme metni gösterilmez.
      expect(await textOf("section[aria-label='Değerlendirme']")).toBe("");

      // Karar 0201: "Yeni yanıt" düğmesi yok, klavye boşluğu 0 (açılış kaydırması ayrı testte).
      const kb = await page.evaluate<string>(
        "getComputedStyle(document.documentElement).getPropertyValue('--kb-inset').trim()",
      );
      expect(["", "0px"]).toContain(kb);
      expect(
        await page.evaluate<boolean>(
          "[...document.querySelectorAll('button')].some((b) => b.textContent.includes('Yeni yanıt'))",
        ),
      ).toBe(false);

      // Karar 0282/0306: tek ızgara; 30 kartın hepsi DOM'da, görünmeyenler erişime kapalı (inert).
      const before = await previewState();
      expect(before.total).toBe(30);
      expect(before.inert).toBeGreaterThan(0);
      expect(before.inert).toBeLessThan(30);
      expect(before.firstInert).toBe(false);
      expect(before.buttons).toEqual(["Tüm 30 sonucu gör"]);

      // Düğme açınca aynı sayfada kırpma kalkar; en fazla 30 (40 ürün olsa da), küçültme düğmesi yok.
      const url = await page.evaluate<string>("location.href");
      expect(await buttonByText("Tüm 30 sonucu gör")).toBe(true);
      await until(async () => (await previewState()).inert === 0, "önizleme açıldı");
      expect(await page.evaluate<string>("location.href")).toBe(url); // sayfa değişmedi
      const after = await previewState();
      expect(after.total).toBe(30);
      expect(after.buttons).toEqual([]);
      expect(await cardCount()).toBe(30);

      const noHScroll = await page.evaluate<boolean>(
        "document.documentElement.scrollWidth <= window.innerWidth + 1",
      );
      expect(noHScroll).toBe(true);
    });
  }

  for (const viewport of [
    { name: "masaüstü", width: 1280, height: 900 },
    { name: "mobil", width: 390, height: 800 },
  ]) {
    it(`${viewport.name}: sayfa yeni açıldığında sohbetin sonuna kaydırılır (karar 0201)`, async () => {
      const id = await oneSearchConversation();
      await page.setViewport({ width: viewport.width, height: viewport.height });
      await open(`/sohbet/${id}`);
      const scroll = await page.evaluate<{ dist: number; y: number }>(
        "({ y: window.scrollY, dist: document.documentElement.scrollHeight - (window.scrollY + window.innerHeight) })",
      );
      // İçerik akıtıldıkça kalan boşluk kadar altta kalabilir.
      expect(scroll.dist <= 150 || scroll.y > 0).toBe(true);
    });
  }

  it("eski arama bloğu kompakt önizleme olarak gelir, açılıp küçülür (karar 0291)", async () => {
    const id = await twoSearchConversation();
    await page.setViewport({ width: 390, height: 800 });
    await open(`/sohbet/${id}`);

    // Yeni kullanıcı mesajından sonra eski blok: tam kart yok, kompakt grup var.
    expect(await cardCount()).toBe(0);
    expect(
      await page.evaluate<boolean>("document.querySelector('[data-compact-trigger]') !== null"),
    ).toBe(true);
    // Açınca eski blok aynı önizleme ızgarası (30 kart, devamı düğmeyle); küçültünce kompakt döner.
    await page.evaluate("document.querySelector('[data-compact-trigger]').click()");
    await until(async () => (await previewState()).total === 30, "eski blok açıldı");
    expect((await previewState()).buttons).toEqual(["Tüm 30 sonucu gör"]);
    expect(await buttonByText("Sonuçları küçült")).toBe(true);
    await until(
      async () =>
        page.evaluate<boolean>("document.querySelector('[data-compact-trigger]') !== null"),
      "tekrar kompakt",
    );
    expect(await cardCount()).toBe(0);
  });
});

/** Bayrak KAPALI sunucu (`E2E_UX_V2_OFF=1`, sunucuda CHAT_UX_V2 yok): bugünkü düzen aynen. */
describe.skipIf(!CHROME || process.env.E2E_UX_V2_OFF !== "1")(
  "sohbet blok düzeni: CHAT_UX_V2 kapalı (gerçek Chrome)",
  () => {
    it("özet satırı ve 'Tüm N sonucu gör' düğmesi yok; kartların hepsi (≤30) görünür; eski blokta açma bağlantısı yok", async () => {
      const id = await twoSearchConversation();
      await page.setViewport({ width: 1280, height: 900 });
      // En yeni blok ürünsüz; eski bloğu görmek için ürünlü sohbet ayrıca açılır.
      const single = await oneSearchConversation();
      await open(`/sohbet/${single}`);
      expect(await cardCount()).toBe(30);
      expect(await textOf("p[aria-label='Sonuç özeti']")).toBe("");
      expect(
        await page.evaluate<boolean>(
          "[...document.querySelectorAll('button')].some((b) => b.textContent.includes('sonucu gör'))",
        ),
      ).toBe(false);
      await open(`/sohbet/${id}`);
      expect(
        await page.evaluate<boolean>(
          "[...document.querySelectorAll('a')].some((a) => a.textContent.trim().startsWith('Sonuçları'))",
        ),
      ).toBe(false);
      // ?ac= bayrak kapalıyken yok sayılır.
      await open(`/sohbet/${id}?ac=2`);
      expect(await cardCount()).toBe(0);
    });
  },
);
