/**
 * Okunan ürün bloğu, yeni mesaj gönderilince küçülmez (issue #746; karar 0291 ve 0201 §2): çalışan Next
 * sunucusu + gerçek başsız Chrome (CDP). YALNIZCA yerel veritabanı ve sunucu; model YOK (sunucuda Gemini
 * anahtarı tanımlı olmamalıdır: gönderim yolu gerçek arayüzden geçer, tur yorumlaması hata verip durur).
 * Sunucu `CHAT_DISCOVERY_ENABLED=true CHAT_UX_V2=true PRODUCT_ACCESS=open` ile açılmalıdır.
 *
 *   E2E_BASE_URL=http://localhost:3332 DATABASE_URL_OWNER=<yerel> SESSION_SECRET=<aynı> \
 *     pnpm --filter @arilla/web test:e2e chat-compact-hold
 *
 * Gönderim yolu gerçektir: kutuya yazılır, gönder düğmesine basılır (`sendMessageAction` ->
 * `router.refresh()` -> `runTurnAction`). Kullanıcı mesajı ile yanıt AYNI yenilemede sayfaya düşer
 * (yenileme tur eyleminden önce sıralanır, tur bitince render edilir); kullanıcı bunu beklerken ürün
 * ızgarasında okur. Yanıt model yerine sahte yorumlayıcıyla veritabanına yazılır; sayfadaki tur eylemi
 * bu yazıdan sonra serbest bırakılır.
 */

import { appendFileSync } from "node:fs";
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
const TAG = `hold${Date.now().toString(36)}`;
const db = createDatabase(requireLocal("DATABASE_URL_OWNER"));
const client = db.$client;
const PRODUCT_COUNT = 40;
const MERCHANTS = 3;
const usage = { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 };
/** Ölçümleri `E2E_LOG` dosyasına da yazar (vitest geçen testlerin çıktısını göstermez). */
function note(...parts: unknown[]): void {
  const line = parts.map((part) => (typeof part === "string" ? part : String(part))).join(" ");
  console.log(line);
  if (process.env.E2E_LOG) appendFileSync(process.env.E2E_LOG, `${line}\n`);
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Sunucu eyleminin sayfada bekletildiği süre: kullanıcı bu pencerede kaydırır. */
const ACTION_DELAY_MS = 1800;
/** Tur eyleminin bekletildiği süre; ölçüm penceresinden (ACTION_DELAY_MS + 3500) uzun. */
const TURN_HOLD_MS = 15_000;
/** Okunan öğenin görünüm konumu bu kadar oynarsa hata (issue: ±24 px). */
const TOLERANCE_PX = 24;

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

async function reply(id: string, text: string): Promise<void> {
  const sent = await submitUserMessage(db, {
    userId,
    conversationId: id,
    request: { kind: "text", text },
  });
  if (sent.status !== "queued") throw new Error(`mesaj: ${sent.status}`);
  const turn = await processPendingTurn(db, {
    userId,
    conversationId: id,
    interpreter: scripted({ reset: true, query: text }),
  });
  if (turn.status !== "answered") throw new Error(`tur: ${turn.status}`);
}

/** `turns` cevaplanmış arama turu olan sohbet (her tur 30 ürün kartı). */
async function searchConversation(turns: number): Promise<string> {
  const created = await createConversation(db, { userId, message: `${TAG} lamba` });
  if (created.status !== "created") throw new Error(created.status);
  const id = created.conversationId;
  const first = await processPendingTurn(db, {
    userId,
    conversationId: id,
    interpreter: scripted({ query: `${TAG} lamba` }),
  });
  if (first.status !== "answered") throw new Error(`ilk tur: ${first.status}`);
  for (let i = 1; i < turns; i++) await reply(id, `${TAG} lamba`);
  return id;
}

interface Sample {
  /** Okunan öğenin görünüm üstüne göre üst kenarı; öğe DOM'dan kalktıysa `null`. */
  top: number | null;
  y: number;
  height: number;
  /** Kompakt önizleme sayısı (`[data-compact-trigger]`). */
  compact: number;
  /** Çizilmiş tam ürün kartı sayısı. */
  cards: number;
  /** Kullanıcı mesajı satırı sayısı. */
  users: number;
}

const SAMPLER = `(() => {
  clearInterval(window.__sampleTimer);
  window.__log = [];
  const read = () => {
    const el = window.__anchorEl;
    const thread = document.querySelector('[data-message]')?.parentElement;
    window.__log.push({
      top: el && el.isConnected ? Math.round(el.getBoundingClientRect().top) : null,
      y: Math.round(scrollY),
      height: document.documentElement.scrollHeight,
      compact: document.querySelectorAll('[data-compact-trigger]').length,
      cards: document.querySelectorAll('li[data-result-card]').length,
      users: thread ? [...thread.children].filter((c) => !c.hasAttribute('data-message')).length : 0,
    });
  };
  read();
  window.__sampleTimer = setInterval(read, 40);
  return true;
})()`;

const log = () => page.evaluate<Sample[]>("window.__log");
const last = async () => (await log()).at(-1) as Sample;
const stopSampler = () => page.evaluate<boolean>("clearInterval(window.__sampleTimer); true");

async function open(path: string, settleMs = 5000): Promise<void> {
  await page.goto(`${BASE}${path}`);
  // #741: ilk açılışta alta tutma sakinleşene (600 ms) ya da 4 sn sınırına kadar sürer.
  await wait(settleMs);
}

/**
 * Gönderim eylemini sayfada geciktirir (kullanıcı bu pencerede kaydırır). Ardından gelen tur eylemi
 * (`runTurnAction`) `window.__release()` çağrılana kadar bekler: sayfa gerçek "yanıt bekleniyor"
 * durumunda kalır. Sunucuda sahte bir `GEMINI_API_KEY` tanımlıdır (yalnız yorumlayıcı kurulabilsin);
 * yanıt önceden yazıldığı için tur eylemi model çağırmadan `idle` döner.
 */
const interceptActions = (text: string) => `(() => {
  const original = window.fetch.bind(window);
  let sent = false;
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  window.__release = () => release(true);
  window.fetch = (input, init) => {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has('next-action')) return original(input, init);
    const body = typeof init?.body === 'string' ? init.body : '';
    if (!sent && body.includes(${JSON.stringify(text)})) {
      sent = true;
      return new Promise((resolve) => setTimeout(resolve, ${ACTION_DELAY_MS})).then(() => original(input, init));
    }
    return sent ? held.then(() => original(input, init)) : original(input, init);
  };
  return true;
})()`;

/** Kullanıcının gerçek girdisi (tekerlek + kaydırma): `onUser` ve ilk açılış izlemesi bırakılır. */
async function userScroll(js: string): Promise<void> {
  await page.evaluate(
    `window.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 })); ${js}; true`,
  );
}

type Reading = "text" | "grid";

/** Okunan öğeyi seçer ve görünümün üstüne yakın (250 px) getirir. Döner: seçilen konum `scrollY`. */
async function startReading(kind: Reading): Promise<number> {
  await page.evaluate(
    kind === "grid"
      ? // Izgaranın ortalarında, kaydırılarak üste getirilebilecek ilk kart (mutlak üst kenarı > 500 px).
        `window.__anchorEl = [...document.querySelectorAll('li[data-result-card]')].find((c) => c.getBoundingClientRect().top + scrollY > 500); true`
      : "window.__anchorEl = document.querySelector('[data-message]'); true",
  );
  await userScroll(
    "window.scrollBy(0, window.__anchorEl.getBoundingClientRect().top - " +
      (kind === "grid" ? 250 : 120) +
      ")",
  );
  await wait(400);
  return page.evaluate<number>("Math.round(scrollY)");
}

async function waitForUserMessages(id: string, count: number): Promise<void> {
  const end = Date.now() + 15_000;
  while (Date.now() < end) {
    const rows = await q<{ n: string }>(
      "SELECT count(*)::text AS n FROM chat_message WHERE conversation_id = $1 AND role = 'user'",
      [id],
    );
    if (Number(rows[0]?.n) >= count) return;
    await wait(100);
  }
  throw new Error("kullanıcı mesajı veritabanına yazılmadı");
}

/**
 * Gerçek arayüzden gönderim; kullanıcı beklerken `readingY`'de okur; yanıt yazılıp sayfaya düşer.
 * Döner: yanıt sayfaya düşmeden hemen önceki örnek ve sonrasındaki örnekler.
 */
async function sendAndLand(
  id: string,
  readingY: number,
  text: string,
  turnsBefore: number,
): Promise<{ before: Sample; after: Sample[] }> {
  await page.evaluate(interceptActions(text));
  await page.click("[data-chat-dock] textarea");
  await page.typeText(text);
  await page.evaluate(SAMPLER);
  await page.click("[data-chat-dock] form button[type='submit']");
  // Gönderim kaydırması başlar; kullanıcı okuduğu yere hemen döner (kendi mesajı sayfada değil).
  await wait(250);
  await userScroll(`window.scrollTo(0, ${readingY})`);
  await waitForUserMessages(id, turnsBefore + 1);
  // Kullanıcı hâlâ bekliyor: yanıt yazılır ama sayfa henüz yenilenmedi.
  const turn = await processPendingTurn(db, {
    userId,
    conversationId: id,
    interpreter: scripted({ reset: true, query: text }),
  });
  if (turn.status !== "answered") throw new Error(`tur: ${turn.status}`);
  await wait(300);
  const before = await last();
  const mark = (await log()).length;
  // Sayfadaki tur eylemi serbest kalır: yanıt zaten yazılı olduğu için sunucu `idle` döner (model
  // çağrısı yok), ardından gerçek akıştaki `router.refresh()` kullanıcı mesajı + yanıtı getirir.
  await page.evaluate("window.__release(); true");
  // Yanıt bloğu (Suspense) gelene kadar bekle, sonra yerleşmesi için biraz daha örnekle.
  const end = Date.now() + 12_000;
  while (Date.now() < end && (await last()).cards < before.cards + 30) await wait(100);
  await wait(1500);
  return { before, after: (await log()).slice(mark) };
}

/** Okunan öğe tüm örneklerde DOM'da kalmalı ve `base`'ten ±24 px'ten fazla oynamamalı. */
function expectStable(base: number, samples: readonly Sample[], what: string): void {
  expect(samples.length, `${what}: örnek yok`).toBeGreaterThan(20);
  for (const s of samples) {
    expect(s.top, `${what}: okunan öğe DOM'dan kalktı`).not.toBeNull();
    expect(Math.abs((s.top as number) - base), `${what}: okunan öğe oynadı`).toBeLessThanOrEqual(
      TOLERANCE_PX,
    );
  }
}

const VIEWPORTS = [
  { name: "masaüstü", width: 1280, height: 900, touch: false },
  { name: "mobil", width: 390, height: 800, touch: true },
];
const ROUTES = [
  { name: "/sohbet/<id>", path: (id: string) => `/sohbet/${id}` },
  { name: "/?s=<id>", path: (id: string) => `/?s=${id}` },
];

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
  if (userId) {
    // Model çağrısı yapılmadığının kanıtı: gerçek yol çalışsaydı `api_usage` satırı olurdu.
    const rows = await q<{ n: string }>(
      "SELECT count(*)::text AS n FROM api_usage WHERE user_id = $1",
      [userId],
    );
    console.log(`api_usage satırı (beklenen 0): ${rows[0]?.n}`);
  }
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

describe.skipIf(!CHROME)(
  "kompakt önizleme davranışları korunur (gerçek Chrome, karar 0291)",
  () => {
    it("sayfa açılırken zaten kompakt olan blok hemen kompakt çizilir (tutma yok)", async () => {
      const id = await searchConversation(2);
      await page.setViewport(VIEWPORTS[0] as (typeof VIEWPORTS)[number]);
      await page.goto(`${BASE}/sohbet/${id}`);
      await wait(1500);
      const state = await page.evaluate<{ compact: number; cards: number }>(
        "({ compact: document.querySelectorAll('[data-compact-trigger]').length, cards: document.querySelectorAll('li[data-result-card]').length })",
      );
      expect(state).toEqual({ compact: 1, cards: 30 });
    });

    it("elle açılan blok yanıt gelince açık kalır; odak küçült düğmesinde kalır", async () => {
      const id = await searchConversation(2);
      await page.setViewport(VIEWPORTS[0] as (typeof VIEWPORTS)[number]);
      await open(`/sohbet/${id}`);
      await page.evaluate("document.querySelector('[data-compact-trigger]').click(); true");
      await wait(600);
      const opened = await page.evaluate<number>(
        "document.querySelectorAll('li[data-result-card]').length",
      );
      expect(opened).toBe(60);
      // Odak "Sonuçları küçült" düğmesinde; yeni mesaj + yanıt sayfaya düşer (DB + refresh).
      await page.evaluate(
        "(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Sonuçları küçült'); b?.focus({ preventScroll: true }); return !!b; })()",
      );
      await reply(id, `${TAG} lamba`);
      await page.evaluate("window.next.router.refresh(); true");
      await wait(4000);
      const after = await page.evaluate<{ cards: number; focus: string; collapseButton: boolean }>(
        "({ cards: document.querySelectorAll('li[data-result-card]').length, focus: document.activeElement?.textContent?.trim() ?? '', collapseButton: [...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Sonuçları küçült') })",
      );
      // Elle açılan ilk blok (30) açık kalır (tercih korunur); ikinci blok tutulabilir ya da kompakt olabilir;
      // yeni blok (30) eklenir. Küçült düğmesi hâlâ var ve odak orada.
      expect(after.cards).toBeGreaterThanOrEqual(60);
      expect(after.collapseButton).toBe(true);
      expect(after.focus).toBe("Sonuçları küçült");
    });
  },
);

describe.skipIf(!CHROME)("önceki ürün bloğu okunurken küçülmez (gerçek Chrome, issue #746)", () => {
  for (const vp of VIEWPORTS) {
    for (const route of ROUTES) {
      describe(`${vp.name} ${route.name}`, () => {
        it("ızgarada okuyan kullanıcı: yanıt gelince blok yerinde kalır; görünümden ayrılınca kompakt olur", async () => {
          const id = await searchConversation(1);
          await page.setViewport(vp);
          await open(route.path(id));
          const y = await startReading("grid");
          const { before, after } = await sendAndLand(id, y, `${TAG} lamba`, 1);
          note(
            `[${vp.name} ${route.name}] ızgara: önce`,
            JSON.stringify(before),
            "sonra",
            JSON.stringify(after.at(-1)),
          );
          // Okunan blok AYNI düğümlerle yerinde: kompakta dönmedi, konumu oynamadı.
          expectStable(before.top as number, after, "ızgara okunurken");
          expect((after.at(-1) as Sample).compact).toBe(0);

          // Kullanıcı mesajı ve yanıt sayfaya düştü (yeni blok eklendi).
          expect((after.at(-1) as Sample).users).toBeGreaterThan(before.users);
          expect((after.at(-1) as Sample).cards).toBeGreaterThan(before.cards);

          // Kullanıcı yeni yanıta iner: eski blok görünümden çıkar, kaydırma durulunca kompakt olur.
          // Bu sırada okunan YENİ öğe (üstte kalan blok küçülürken) yerinde kalmalı.
          await page.evaluate(
            "window.__anchorEl = document.querySelectorAll('li[data-result-card]')[34]; true",
          );
          await userScroll(
            "window.scrollBy(0, window.__anchorEl.getBoundingClientRect().top - 250)",
          );
          await page.evaluate(SAMPLER);
          const base = (await last()).top as number;
          await wait(1800);
          await stopSampler();
          const settled = await log();
          note(
            `[${vp.name} ${route.name}] ayrılınca: önce`,
            JSON.stringify(settled[0]),
            "sonra",
            JSON.stringify(settled.at(-1)),
          );
          expect((settled.at(-1) as Sample).compact).toBe(1);
          expect((settled.at(-1) as Sample).cards).toBe(30);
          expectStable(base, settled, "üstteki blok küçülürken");
        });
      });
    }
  }
});
