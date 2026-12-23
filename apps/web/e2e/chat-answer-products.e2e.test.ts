/**
 * Cevabın dayandığı ürün kartları (karar 0270): çalışan Next sunucusu + gerçek başsız Chrome.
 * Yalnızca YEREL veritabanı; model sahtedir (turları test süreci işler). Sunucu
 * `CHAT_DISCOVERY_ENABLED=true CHAT_UX_V2=true CHAT_TURN_V3=true PRODUCT_ACCESS=open` ile açılır;
 * `CHAT_ANSWER_PRODUCT_REFS=on` sunucuda açıksa test sürecinde `E2E_ANSWER_REFS=on` verilir.
 * `E2E_SHOT_DIR` verilirse ekran görüntüleri oraya yazılır.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type ChatInterpreter,
  createConversation,
  generateRawToken,
  hashToken,
  type InterpretRequest,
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
const REFS_ON = process.env.E2E_ANSWER_REFS === "on";
const SHOTS = process.env.E2E_SHOT_DIR;
const TAG = `Nordaya${Date.now().toString(36).replace(/[0-9]/g, "a")}`;
const LABEL = "Cevabın dayandığı ürünler";
const QUESTION = "Bu ürünlerin farkları neler, hangisi daha uygun?";
const db = createDatabase(requireLocal("DATABASE_URL_OWNER"));
const client = db.$client;
const usage = { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const PRODUCTS: Array<[string, number, string]> = [
  ["keten abajur masa lambası", 124_900, "mobilya-minimalist-salon"],
  ["seramik gövde masa lambası", 89_900, "mobilya-modern-salon-dekoru"],
  ["pirinç ayaklı lambader", 249_900, "moda-aksesuar-giysi"],
  ["cam küre masa lambası", 69_900, "mobilya-minimalist-salon"],
  ["ahşap tripod lambader", 189_900, "mobilya-modern-salon-dekoru"],
];

let userId = 0;
let merchantId = 0;
let browser: Browser | undefined;
let page: CdpPage;
const productIds: number[] = [];

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await client.query(sql, params)).rows as T[];
}

function fake(value: (request: InterpretRequest) => unknown): ChatInterpreter {
  return {
    modelVersion: "e2e-fake",
    async interpret(request) {
      return { value: value(request), usage, modelVersion: "e2e-fake" };
    },
  };
}

/** Kanıtı ilk ve üçüncü ürüne dayanan iki paragraflık cevap. */
const answering = fake((request) => ({
  action: "answer",
  message: "Kısa özet.",
  question: null,
  intent: null,
  answer: {
    paragraphs: [0, 2].map((index) => {
      const fact = request.resultFacts?.[index];
      if (!fact) throw new Error("no fact");
      return {
        text: `${fact.title} ürünü ${fact.price_try} TL fiyatla listeleniyor.`,
        evidence: [
          { item: fact.id, field: "title", quote: fact.title },
          { item: fact.id, field: "price", quote: String(fact.price_try) },
        ],
      };
    }),
  },
}));

async function searchConversation(): Promise<string> {
  const created = await createConversation(db, { userId, message: `${TAG} lamba` });
  if (created.status !== "created") throw new Error(created.status);
  const done = await processPendingTurn(db, {
    userId,
    conversationId: created.conversationId,
    interpreter: fake(() => ({
      action: "search",
      message: "Aşağıda arıyorum.",
      question: null,
      intent: { reset: false, clear: false, remove: [], query: TAG },
    })),
  });
  if (done.status !== "answered") throw new Error(done.status);
  return created.conversationId;
}

async function ask(conversationId: string): Promise<void> {
  // Sayfa açıkken bekleyen mesajı istemci işlemesin diye önce sayfadan çıkılır.
  await page.goto("about:blank");
  const sent = await submitUserMessage(db, {
    userId,
    conversationId,
    request: { kind: "text", text: QUESTION },
  });
  if (sent.status !== "queued") throw new Error(sent.status);
  const done = await processPendingTurn(db, { userId, conversationId, interpreter: answering });
  if (done.status !== "answered") throw new Error(done.status);
}

async function open(conversationId: string): Promise<void> {
  await page.goto(`${BASE}/?s=${conversationId}`);
  await wait(3500);
}

const answerList = () =>
  page.evaluate<{
    labelCount: number;
    hrefs: string[];
    prices: string[];
    columns: number;
    overflow: number;
    saveButtons: number;
    menuButtons: number;
    text: string;
  }>(`(() => {
    const lists = [...document.querySelectorAll('ul[aria-labelledby^="sohbet-cevap-urunleri-"]')];
    const items = lists[0] ? [...lists[0].children] : [];
    return {
      labelCount: [...document.querySelectorAll('p')].filter((p) => p.textContent === ${JSON.stringify(LABEL)}).length,
      hrefs: items.map((li) => li.querySelector('a[href^="/urun/"]')?.getAttribute('href') ?? ''),
      prices: items.map((li) => li.innerText.match(/[0-9.]+(,[0-9]+)?\\s*TL/)?.[0] ?? li.innerText),
      columns: lists[0] ? getComputedStyle(lists[0]).gridTemplateColumns.split(' ').length : 0,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      saveButtons: lists[0]?.querySelectorAll('button[aria-label^="Kaydet"]').length ?? 0,
      menuButtons: lists[0]?.querySelectorAll('button[aria-label^="Ürün işlemleri"]').length ?? 0,
      text: lists[0]?.closest('li')?.innerText ?? '',
    };
  })()`);

async function shot(name: string): Promise<void> {
  if (!SHOTS) return;
  await page.evaluate(
    `(() => { const el = document.querySelector('ul[aria-labelledby^="sohbet-cevap-urunleri-"]') ?? document.querySelector('[role="log"] > li:last-child'); el?.closest('li')?.scrollIntoView({ block: 'center' }); })()`,
  );
  await wait(800);
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(), "base64"));
}

beforeAll(async () => {
  if (!CHROME) return;
  process.env.CHAT_DISCOVERY_ENABLED = "true";
  process.env.CHAT_UX_V2 = "true";
  process.env.CHAT_TURN_V3 = "true";
  process.env.CHAT_RESULT_ANSWER = "true";
  process.env.CHAT_ANSWER_PRODUCT_REFS = REFS_ON ? "on" : "";
  const user = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ($1, 'user') RETURNING id",
    [`${TAG}@test.local`],
  );
  userId = Number(user[0]?.id);
  process.env.CHAT_RESULT_ANSWER_USERS = String(userId);
  const token = generateRawToken();
  await q(
    "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '2 hours')",
    [userId, hashToken(token)],
  );
  const merchant = await q<{ id: string }>(
    `INSERT INTO merchant (slug, name, domain, source_type, trust_score)
     VALUES ($1, 'Örnek Mağaza', $2, 'xml_feed', 80) RETURNING id`,
    [TAG.toLowerCase(), `${TAG.toLowerCase()}.test`],
  );
  merchantId = Number(merchant[0]?.id);
  for (const [index, [name, price, image]] of PRODUCTS.entries()) {
    const key = `${TAG.toLowerCase()}-${index}`;
    const product = await q<{ id: string }>(
      `INSERT INTO product (slug, title, min_price, primary_image_url, offer_count)
       VALUES ($1, $2, $3, $4, 1) RETURNING id`,
      [key, `${TAG} ${name}`, price, `${BASE}/g%C3%B6rsel/desktop/optimized/${image}.webp`],
    );
    const productId = Number(product[0]?.id);
    productIds.push(productId);
    await q(
      `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, in_stock)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
      [merchantId, productId, key, `https://${key}.test/urun`, `${TAG} ${name}`, price],
    );
  }
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.setCookie(BASE, "session", token);
  await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
});

afterAll(async () => {
  await browser?.close();
  if (userId) await q("DELETE FROM saved_item WHERE user_id = $1", [userId]);
  if (productIds.length > 0) {
    await q("DELETE FROM offer WHERE product_id = ANY($1)", [productIds]);
    await q("DELETE FROM product WHERE id = ANY($1)", [productIds]);
  }
  if (merchantId) await q("DELETE FROM merchant WHERE id = $1", [merchantId]);
  if (userId) {
    await q("DELETE FROM api_usage WHERE user_id = $1", [userId]);
    await q("DELETE FROM app_user WHERE id = $1", [userId]);
  }
  await client.end();
});

describe.skipIf(!CHROME)("answer product cards (decision 0270)", () => {
  it.runIf(REFS_ON)("shows the cited products under the answer, desktop and mobile", async () => {
    await page.setViewport({ width: 1280, height: 900 });
    const id = await searchConversation();
    await open(id); // snapshot'ı sayfa yazar
    await ask(id);
    await open(id);

    const [row] = await q<{ payload: { answer: { refs: { productId: number }[] } } }>(
      "SELECT payload FROM chat_message WHERE conversation_id = $1 AND kind = 'notice'",
      [id],
    );
    const refs = row?.payload.answer.refs ?? [];
    expect(refs).toHaveLength(2);
    const slugs = await q<{ id: string; slug: string }>(
      "SELECT id, slug FROM product WHERE id = ANY($1)",
      [refs.map((r) => r.productId)],
    );
    const expected = refs.map(
      (r) => `/urun/${slugs.find((s) => Number(s.id) === r.productId)?.slug}`,
    );

    const desktop = await answerList();
    expect(desktop.labelCount).toBe(1);
    expect(desktop.hrefs).toEqual(expected);
    expect(desktop.saveButtons).toBe(2);
    expect(desktop.menuButtons).toBe(2);
    expect(desktop.overflow).toBeLessThanOrEqual(0);
    // Kart fiyatı, cevap metnindeki (modelin gördüğü) fiyatla aynı.
    for (const price of desktop.prices) {
      const digits = price.replace(/[^0-9,]/g, "").split(",")[0];
      expect(desktop.text.replaceAll(".", "")).toContain(`${digits} TL fiyatla`);
    }
    await shot("answer-cards-desktop");

    await page.setViewport({ width: 390, height: 844, touch: true });
    await open(id);
    const mobile = await answerList();
    expect(mobile.hrefs).toEqual(expected);
    expect(mobile.columns).toBe(2);
    expect(mobile.overflow).toBeLessThanOrEqual(0);
    await shot("answer-cards-mobile");

    // Kaydetme, cevap kartından gerçek ürün kimliğiyle yazılır.
    await page.evaluate(
      `document.querySelector('ul[aria-labelledby^="sohbet-cevap-urunleri-"] button[aria-label^="Kaydet"]').click()`,
    );
    await wait(1500);
    const saved = await q<{ product_id: string }>(
      "SELECT product_id FROM saved_item WHERE user_id = $1",
      [userId],
    );
    expect(saved.map((row) => Number(row.product_id))).toEqual([refs[0]?.productId]);

    // Kart üzerindeki ürün menüsü sohbetten çıkmadan açılır.
    await page.evaluate(
      `document.querySelector('ul[aria-labelledby^="sohbet-cevap-urunleri-"] button[aria-label^="Ürün işlemleri"]').click()`,
    );
    await wait(800);
    expect(
      await page.evaluate<boolean>("!!document.querySelector('dialog[open], [role=dialog]')"),
    ).toBe(true);
  });

  it.runIf(!REFS_ON)("flag off: the answer is plain text, as before", async () => {
    await page.setViewport({ width: 1280, height: 900 });
    const id = await searchConversation();
    await open(id);
    await ask(id);
    await open(id);
    const result = await answerList();
    expect(result.labelCount).toBe(0);
    expect(result.hrefs).toEqual([]);
    expect(await page.evaluate<string>("document.body.innerText")).toContain("TL fiyatla");
    await shot("answer-flag-off-desktop");
  });
});
