/**
 * Sohbet ürün deneyimi v1, özellikler BİRLİKTE açıkken (karar 0266, 0268, 0270): çalışan `next start`
 * + gerçek başsız Chrome. Yalnız YEREL veritabanı; model sahtedir (turları test süreci işler).
 *
 *   açık  : CHAT_DISCOVERY_ENABLED=true CHAT_UX_V2=true CHAT_TURN_V3=true CHAT_SSE=on CHAT_FOLLOWUPS=on
 *           PRODUCT_ACCESS=open CHAT_RESEARCH_TIMELINE=on CHAT_COMPARE_SAFE=on CHAT_ANSWER_PRODUCT_REFS=on
 *   kapalı: aynısı, son üç bayrak verilmeden
 *
 *   E2E_BASE_URL=<açık> E2E_BASE_URL_OFF=<kapalı> DATABASE_URL_OWNER=<yerel> CHROME_PATH=<chrome> \
 *     [E2E_SHOTS=<klasör>] pnpm --filter @arilla/web test:e2e chat-release
 */
import { mkdirSync, writeFileSync } from "node:fs";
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

const ON = process.env.E2E_BASE_URL_OFF ? requireLocal("E2E_BASE_URL").replace(/\/+$/, "") : "";
const OFF = ON ? requireLocal("E2E_BASE_URL_OFF").replace(/\/+$/, "") : "";
const CHROME = findChrome();
const SHOTS = process.env.E2E_SHOTS;
const TAG = `Veltra${Date.now().toString(36).replace(/[0-9]/g, "a")}`;
const COMPARE = `${TAG} alfa mı ${TAG} beta mı hangisi`;
const QUESTION = "Bu ürünlerin farkları neler, hangisi daha uygun?";
const usage = { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const db = createDatabase(requireLocal("DATABASE_URL_OWNER"));
const client = db.$client;

const PRODUCTS: Array<[string, number, string]> = [
  ["alfa telefon 128 GB", 4_000_000, "mobilya-minimalist-salon"],
  ["beta telefon 256 GB", 5_000_000, "mobilya-modern-salon-dekoru"],
  ["gama telefon 512 GB", 6_000_000, "moda-aksesuar-giysi"],
  ["delta telefon 64 GB", 3_000_000, "mobilya-minimalist-salon"],
  ["Hava M4 16GB", 9_000_000, "mobilya-minimalist-salon"],
  ["Hava M4 24GB", 9_500_000, "mobilya-modern-salon-dekoru"],
  ["Hava M5 16GB", 8_000_000, "moda-aksesuar-giysi"],
  ["Hava M5 uyumlu adaptör", 100_000, "mobilya-minimalist-salon"],
  ["Yel R1 128GB Outlet", 3_000_000, "mobilya-minimalist-salon"],
  ["Yel R2 128GB", 4_000_000, "moda-aksesuar-giysi"],
  ["Kum Z4 128GB", 2_000_000, "mobilya-minimalist-salon"],
  ["Kum Z5 128GB", 2_500_000, "moda-aksesuar-giysi"],
  ["Phone Case For Kum Z5 Z4", 5_000, "mobilya-modern-salon-dekoru"],
];

let userId = 0;
let token = "";
let otherToken = "";
let merchantId = 0;
let browser: Browser | undefined;
let page: CdpPage;
let conversationId = "";
let modelCalls = 0;
const userIds: number[] = [];
const productIds: number[] = [];

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await client.query(sql, params)).rows as T[];
}

function fake(value: (request: InterpretRequest) => unknown): ChatInterpreter {
  return {
    modelVersion: "e2e-fake",
    async interpret(request, opts) {
      modelCalls += 1;
      opts?.onCall?.({ modelVersion: "e2e-fake", httpStatus: 200, usage });
      return { value: value(request), usage, modelVersion: "e2e-fake" };
    },
  };
}

const searching = fake(() => ({
  action: "search",
  message: "Aşağıda arıyorum.",
  question: null,
  intent: { reset: false, clear: false, remove: [], query: TAG },
}));

const answering = fake((request) => ({
  action: "answer",
  message: "Kısa özet.",
  question: null,
  intent: null,
  answer: {
    paragraphs: [0, 1].map((index) => {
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

async function process_(id: string, interpreter: ChatInterpreter): Promise<void> {
  const done = await processPendingTurn(db, { userId, conversationId: id, interpreter });
  if (done.status !== "answered") throw new Error(done.status);
}

async function newConversation(message: string): Promise<string> {
  const created = await createConversation(db, { userId, message });
  if (created.status !== "created") throw new Error(created.status);
  await process_(created.conversationId, searching);
  return created.conversationId;
}

async function open(base: string, id: string, session = token): Promise<void> {
  await page.goto("about:blank");
  await page.setCookie(base, "session", session);
  await page.setCookie(base, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
  await page.goto(`${base}/?s=${id}`);
  await wait(3500);
}

const read = () =>
  page.evaluate<{
    comparison: number;
    comparisonHrefs: string[];
    gridHrefs: string[];
    answerHrefs: string[];
    gaps: string[];
    tables: string[][];
    timeline: string;
    overflow: number;
    text: string;
  }>(`(() => {
    const hrefs = (root) => root ? [...root.querySelectorAll('li a[href^="/urun/"]')].filter((a) => !a.closest('table')).map((a) => a.getAttribute('href')) : [];
    const block = document.querySelector('[data-chat-comparison]');
    const answer = document.querySelector('ul[aria-labelledby^="sohbet-cevap-urunleri-"]');
    const grid = document.querySelector('ul[aria-labelledby^="sohbet-sonuc-"]');
    return {
      comparison: document.querySelectorAll('[data-chat-comparison]').length,
      comparisonHrefs: hrefs(block),
      gridHrefs: [...new Set(hrefs(grid))],
      answerHrefs: hrefs(answer),
      gaps: [...document.querySelectorAll('p')].map((p) => p.textContent ?? '').filter((t) => t.startsWith('Fiyat farkı')),
      tables: [...document.querySelectorAll('[role="log"] table')].map((t) => [...t.querySelectorAll('tbody th')].map((th) => th.textContent ?? '')),
      timeline: document.querySelector('[role="log"] details > summary')?.textContent ?? '',
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      text: document.querySelector('[role="log"]')?.innerText ?? '',
    };
  })()`);

const dialogColumns = () =>
  page.evaluate<number>(`document.querySelectorAll('dialog[open] thead th').length - 1`);

const clickText = (text: string) =>
  page.evaluate<boolean>(`(() => {
    const el = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === ${JSON.stringify(text)});
    el?.click();
    return Boolean(el);
  })()`);

/** Karar 0291: ardından yeni kullanıcı mesajı gelen ürün ızgarası kompakt başlar; tam ızgara açılır. */
async function expandEarlierResults(): Promise<void> {
  const opened = await page.evaluate<boolean>(`(() => {
    const trigger = document.querySelector('[data-compact-trigger]');
    trigger?.click();
    return Boolean(trigger);
  })()`);
  expect(opened).toBe(true);
  await wait(1500);
}

async function shot(name: string, selector: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(
    `document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'start' }); window.scrollBy(0, -150)`,
  );
  await wait(800);
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(), "base64"));
}

async function slugsByTitle(...names: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const name of names) {
    const [row] = await q<{ slug: string }>("SELECT slug FROM product WHERE title = $1", [
      `${TAG} ${name}`,
    ]);
    out.push(`/urun/${row?.slug}`);
  }
  return out;
}

beforeAll(async () => {
  if (!CHROME || !ON) return;
  for (const [key, value] of Object.entries({
    CHAT_DISCOVERY_ENABLED: "true",
    CHAT_UX_V2: "true",
    CHAT_TURN_V3: "true",
    CHAT_SSE: "on",
    CHAT_RESULT_ANSWER: "true",
    CHAT_ANSWER_PRODUCT_REFS: "on",
    CHAT_COMPARE_SAFE: "on",
  })) {
    process.env[key] = value;
  }
  for (const label of ["a", "b"]) {
    const user = await q<{ id: string }>(
      "INSERT INTO app_user (email, role) VALUES ($1, 'user') RETURNING id",
      [`${TAG}-${label}@test.local`],
    );
    const id = Number(user[0]?.id);
    userIds.push(id);
    const raw = generateRawToken();
    await q(
      "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '2 hours')",
      [id, hashToken(raw)],
    );
    if (label === "a") {
      userId = id;
      token = raw;
    } else otherToken = raw;
  }
  process.env.CHAT_RESULT_ANSWER_USERS = String(userId);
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
      [key, `${TAG} ${name}`, price, `${ON}/g%C3%B6rsel/desktop/optimized/${image}.webp`],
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
  await page.setViewport({ width: 1280, height: 900 });
});

afterAll(async () => {
  await browser?.close();
  if (userIds.length > 0) await q("DELETE FROM saved_item WHERE user_id = ANY($1)", [userIds]);
  if (productIds.length > 0) {
    await q("DELETE FROM offer WHERE product_id = ANY($1)", [productIds]);
    await q("DELETE FROM product WHERE id = ANY($1)", [productIds]);
  }
  if (merchantId) await q("DELETE FROM merchant WHERE id = $1", [merchantId]);
  if (userIds.length > 0) {
    await q("DELETE FROM api_usage WHERE user_id = ANY($1)", [userIds]);
    await q("DELETE FROM app_user WHERE id = ANY($1)", [userIds]);
  }
  await client.end();
});

describe.skipIf(!CHROME || !ON)("sohbet ürün deneyimi v1 (özellikler birlikte)", () => {
  it("karşılaştırma isteği: doğru ürünler, fiyat farkı, tablo, çizelge; liste sırası değişmez", async () => {
    conversationId = await newConversation(COMPARE);
    await open(OFF, conversationId);
    const off = await read();
    await open(ON, conversationId);
    const on = await read();
    expect(on.comparison).toBe(1);
    expect(on.comparisonHrefs).toEqual(
      await slugsByTitle("alfa telefon 128 GB", "beta telefon 256 GB"),
    );
    expect(on.gaps).toEqual(["Fiyat farkı: 10.000 TL (yüksek fiyata göre %20)"]);
    expect(on.tables[0]).toEqual(["Fiyat", "Mağaza", "Teklif sayısı", "Başlıktaki değerler"]);
    expect(on.text).not.toMatch(/kazanan|en iyi seçenek|öneriyorum/i);
    expect(on.timeline).toContain("Arama tamamlandı");
    expect(on.gridHrefs).toEqual(off.gridHrefs);
    expect(on.overflow).toBeLessThanOrEqual(0);
    await shot("release-compare-desktop", "[data-chat-comparison]");
  });

  it("modal karşılaştırma: satır içi düğme 2 ürün açar", async () => {
    await open(ON, conversationId);
    expect(await clickText("Ayrıntılı karşılaştır")).toBe(true);
    await wait(1500);
    expect(await dialogColumns()).toBe(2);
    await shot("release-compare-modal-desktop", "dialog[open]");
  });

  // PR #622 (karar 0246 güncellemesi): karşılaştırma artık takip önerisi olarak sunulmaz.
  it("takip önerilerinde karşılaştırma önerisi yoktur", async () => {
    await open(ON, await newConversation(`${TAG} telefon`));
    const suggestions = await page.evaluate<string[]>(
      "[...document.querySelectorAll(\"ul[aria-label='Sonraki adımlar'] li\")].map((li) => li.textContent.trim())",
    );
    // Olumlu denetim: liste gerçekten çizildi (yalnız yokluğu aramak boş sayfada da geçerdi).
    expect(suggestions).toContain("Daha uygun fiyatlıları göster");
    expect(suggestions.join(" | ")).not.toMatch(/karşılaştır/i);
  });

  it("takip sorusu: cevap kartları + karşılaştırma; model çağrısı yalnız tur başına bir", async () => {
    await page.goto("about:blank");
    const sent = await submitUserMessage(db, {
      userId,
      conversationId,
      request: { kind: "text", text: QUESTION },
    });
    if (sent.status !== "queued") throw new Error(sent.status);
    await process_(conversationId, answering);
    await open(ON, conversationId);
    await expandEarlierResults();
    const on = await read();
    expect(on.answerHrefs).toHaveLength(2);
    expect(on.answerHrefs).toEqual(on.gridHrefs.slice(0, 2));
    expect(on.tables).toHaveLength(2); // arama bloğunun karşılaştırması (kompakt ızgaranın dışında) + cevap
    expect(on.comparison).toBe(1);
    await shot("release-answer-desktop", 'ul[aria-labelledby^="sohbet-cevap-urunleri-"]');

    await page.evaluate(
      `document.querySelector('ul[aria-labelledby^="sohbet-cevap-urunleri-"] button[aria-label^="Kaydet"]').click()`,
    );
    await wait(1500);
    expect(await q("SELECT 1 FROM saved_item WHERE user_id = $1", [userId])).toHaveLength(1);

    // Üç tur (iki sohbet + takip) = üç model çağrısı; sayfa çizimleri (karşılaştırma, kartlar, çizelge) çağrı eklemez.
    expect(modelCalls).toBe(3);
    const calls = await q<{ n: string }>("SELECT count(*) AS n FROM api_usage WHERE user_id = $1", [
      userId,
    ]);
    expect(Number(calls[0]?.n)).toBe(3);
  });

  it("yalın 'M4 mü M5 mi': birleşik niyet metnine rağmen iki model de karşılaştırılır", async () => {
    const combined = fake(() => ({
      action: "search",
      message: "Aşağıda arıyorum.",
      question: null,
      intent: { reset: false, clear: false, remove: [], query: `${TAG} Hava M4 M5` },
    }));
    const before = modelCalls;
    await page.goto("about:blank");
    const created = await createConversation(db, { userId, message: `${TAG} Hava M4 mü M5 mi?` });
    if (created.status !== "created") throw new Error(created.status);
    await process_(created.conversationId, combined);
    await open(ON, created.conversationId);
    const on = await read();
    expect(modelCalls).toBe(before + 1);
    expect(on.comparison).toBe(1);
    expect(on.comparisonHrefs).toEqual(await slugsByTitle("Hava M4 16GB", "Hava M5 16GB"));
    expect(on.gridHrefs).toHaveLength(3);
    expect(on.gridHrefs).not.toContain((await slugsByTitle("Hava M5 uyumlu adaptör"))[0]);
    expect(on.text).not.toContain("eşleşen ürün bulamadım");
    await shot("release-compare-m4m5-desktop", "[data-chat-comparison]");
    await page.setViewport({ width: 390, height: 844, touch: true });
    await open(ON, created.conversationId);
    const mobile = await read();
    expect(mobile.comparison).toBe(1);
    expect(mobile.overflow).toBeLessThanOrEqual(0);
    await shot("release-compare-m4m5-mobile", "[data-chat-comparison]");
    await page.setViewport({ width: 1280, height: 900 });
  });

  it("ürün durumu farklıysa fiyat farkı ve yüzde gösterilmez", async () => {
    const combined = fake(() => ({
      action: "search",
      message: "Aşağıda arıyorum.",
      question: null,
      intent: { reset: false, clear: false, remove: [], query: `${TAG} Yel R1 R2` },
    }));
    await page.goto("about:blank");
    const created = await createConversation(db, { userId, message: `${TAG} Yel R1 mi R2 mi?` });
    if (created.status !== "created") throw new Error(created.status);
    await process_(created.conversationId, combined);
    await open(ON, created.conversationId);
    const on = await read();
    expect(on.comparison).toBe(1);
    expect(on.gaps).toEqual([]);
    expect(on.text).toContain("Ürün durumları farklı olduğu için fiyat farkı hesaplanmadı");
    expect(on.text).not.toMatch(/yüksek fiyata göre %/);
    expect(on.tables[0]).toContain("Durum (başlığa göre)");
    await shot("release-compare-condition-desktop", "[data-chat-comparison]");
  });

  it("takip: 'Peki Z5 ile farkı ne?' önceki modelle karşılaştırır; kılıf ve eski cevap yok", async () => {
    const asked = (query: string) =>
      fake(() => ({
        action: "search",
        message: "Aşağıda arıyorum.",
        question: null,
        intent: { reset: false, clear: false, remove: [], query },
      }));
    await page.goto("about:blank");
    const created = await createConversation(db, { userId, message: `${TAG} Kum Z4` });
    if (created.status !== "created") throw new Error(created.status);
    await process_(created.conversationId, asked(`${TAG} Kum Z4`));
    const sent = await submitUserMessage(db, {
      userId,
      conversationId: created.conversationId,
      request: { kind: "text", text: "Peki Z5 ile farkı ne?" },
    });
    if (sent.status !== "queued") throw new Error(sent.status);
    const before = modelCalls;
    await process_(created.conversationId, asked(`${TAG} Kum Z5 farkı`));
    await open(ON, created.conversationId);
    const on = await read();
    expect(modelCalls).toBe(before + 1);
    expect(on.comparison).toBe(1);
    expect(on.comparisonHrefs).toEqual(await slugsByTitle("Kum Z4 128GB", "Kum Z5 128GB"));
    // Yalnız karşılaştırma turunun listesi (ilk mesajın normal araması kılıfı gösterebilir).
    const lastGrid = await page.evaluate<string>(
      `[...document.querySelectorAll('ul[aria-labelledby^="sohbet-sonuc-"]')].at(-1)?.textContent ?? ''`,
    );
    expect(lastGrid).toContain("Kum Z5 128GB");
    expect(lastGrid).not.toContain("Phone Case");
    await shot("release-compare-followup-desktop", "[data-chat-comparison]");
  });

  it("takip: eş model belirsizse hangisiyle karşılaştırılacağı sorulur", async () => {
    await page.goto("about:blank");
    const asked = fake(() => ({
      action: "search",
      message: "Aşağıda arıyorum.",
      question: null,
      intent: { reset: false, clear: false, remove: [], query: `${TAG} Kum Z9` },
    }));
    const created = await createConversation(db, { userId, message: "Peki Z9 ile farkı ne?" });
    if (created.status !== "created") throw new Error(created.status);
    await process_(created.conversationId, asked);
    await open(ON, created.conversationId);
    const on = await read();
    expect(on.comparison).toBe(0);
    expect(on.text).toContain("diğer modeli de yazar mısın?");
  });

  it("mobil: taşma yok, kartlar iki sütun", async () => {
    await page.setViewport({ width: 390, height: 844, touch: true });
    await open(ON, conversationId);
    const on = await read();
    expect(on.comparison).toBe(1);
    expect(on.answerHrefs).toHaveLength(2);
    expect(on.overflow).toBeLessThanOrEqual(0);
    await shot("release-compare-mobile", "[data-chat-comparison]");
    await shot("release-answer-mobile", 'ul[aria-labelledby^="sohbet-cevap-urunleri-"]');
    await page.setViewport({ width: 1280, height: 900 });
  });

  it("başka kullanıcı sohbeti göremez", async () => {
    await open(ON, conversationId, otherToken);
    const other = await read();
    expect(other.comparison).toBe(0);
    expect(other.text).not.toContain(TAG);
  });

  it("bayraklar kapalı: aynı sohbet eski görünümüyle (cevap kaydında atıf olsa bile)", async () => {
    await open(OFF, conversationId);
    await expandEarlierResults();
    const off = await read();
    expect(off.comparison).toBe(0);
    expect(off.answerHrefs).toEqual([]);
    expect(off.tables).toEqual([]);
    expect(off.timeline).toBe("");
    expect(off.text).toContain("TL fiyatla listeleniyor");
    // Arama bu fikstürde 3 ürün döndürür; açık/kapalı eşitliği ilk testte doğrulanır.
    // Snapshot karşılaştırma aramasından: iki seçeneğin ürünleri.
    expect(off.gridHrefs).toHaveLength(2);
    await shot("release-flags-off-desktop", 'ul[aria-labelledby^="sohbet-sonuc-"]');
  });
});
