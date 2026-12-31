/**
 * Sohbet ilk açılışta sona kaydırma (karar 0201 §2, issue #737): çalışan Next sunucusu + gerçek başsız Chrome (CDP).
 * Yalnızca YEREL veritabanı ve sunucu; model sahtedir. Sunucu
 * `CHAT_DISCOVERY_ENABLED=true CHAT_UX_V2=true PRODUCT_ACCESS=open` ile açılmalıdır.
 *
 *   E2E_BASE_URL=http://localhost:3332 DATABASE_URL_OWNER=<yerel> SESSION_SECRET=<aynı> \
 *     pnpm --filter @arilla/web test:e2e chat-initial-scroll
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
const TAG = `scr${Date.now().toString(36)}`;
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

async function searchConversation(turns = 1): Promise<string> {
  const created = await createConversation(db, { userId, message: `${TAG} lamba` });
  if (created.status !== "created") throw new Error(created.status);
  const id = created.conversationId;
  const first = await processPendingTurn(db, {
    userId,
    conversationId: id,
    interpreter: scripted({ query: `${TAG} lamba` }),
  });
  if (first.status !== "answered") throw new Error(`ilk tur: ${first.status}`);
  for (let i = 1; i < turns; i++) await reply(id, `${TAG} lamba modeli ${i}`);
  return id;
}

interface Pos {
  y: number;
  dist: number;
  height: number;
}
const pos = () =>
  page.evaluate<Pos>(
    "({ y: Math.round(scrollY), dist: Math.round(document.documentElement.scrollHeight - (scrollY + innerHeight)), height: document.documentElement.scrollHeight })",
  );
async function open(path: string, settleMs = 3500): Promise<void> {
  await page.goto(`${BASE}${path}`);
  await wait(settleMs);
}
const NEAR = 150;

/**
 * Sayfayı açar ve uygulamanın ilk kaydırmayı tamamladığı ana (belgenin sonuna inildiği an) kadar
 * bekler (#747). `load` olayı beklenmez: görseller yüzünden alta tutma penceresi
 * (`INITIAL_SETTLE_QUIET_MS`) kapandıktan sonra gelebiliyor. O an hiç gelmezse süre dolunca devam
 * edilir ve kararı testin kendi beklentisi verir.
 */
async function openUntilFirstScroll(id: string): Promise<void> {
  await page.send("Page.navigate", { url: `${BASE}/sohbet/${id}` });
  const atEnd = `location.href.includes(${JSON.stringify(id)}) && !!document.querySelector('[data-chat-dock]') && window.scrollY > 0 && document.documentElement.scrollHeight - (window.scrollY + window.innerHeight) <= 2`;
  for (const end = Date.now() + 5000; Date.now() < end; await wait(10)) {
    if (await page.evaluate<boolean>(atEnd).catch(() => false)) return;
  }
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

const VIEWPORTS = [
  { name: "masaüstü", width: 1280, height: 900, touch: false },
  { name: "mobil", width: 390, height: 800, touch: true },
];

describe.skipIf(!CHROME)("sohbet ilk açılışta alta kaydırma (gerçek Chrome)", () => {
  for (const vp of VIEWPORTS) {
    describe(vp.name, () => {
      it("yeni açılan sohbet sona kaydırılır; ızgara yerleştikten sonra da altta kalır", async () => {
        const id = await searchConversation();
        await page.setViewport(vp);
        await open(`/sohbet/${id}`);
        const p = await pos();
        console.log(`[${vp.name}] ilk açılış`, JSON.stringify(p));
        expect(p.height).toBeGreaterThan(vp.height * 1.3);
        expect(p.dist).toBeLessThanOrEqual(NEAR);
      });

      it("sabit alt panel açılışta büyüyüp kaydırma boşluğunu geç güncellese de belgenin sonuna iner (#737, 266 px hatası)", async () => {
        const id = await searchConversation();
        await page.setViewport(vp);
        await openUntilFirstScroll(id);
        // Soru paneli gibi: sabit alanın yüksekliği büyür; `--dock-h` (kaydırma boşluğu) belge büyüdükten
        // SONRA, panelin kendi ResizeObserver'ında güncellenir.
        const grown = await page.evaluate<boolean>(
          "(() => { const d = document.querySelector('[data-chat-dock]'); if (!d) return false; const x = document.createElement('div'); x.style.height = '300px'; d.appendChild(x); return true; })()",
        );
        expect(grown).toBe(true);
        await wait(4000);
        const p = await pos();
        console.log(`[${vp.name}] panel büyüdü`, JSON.stringify(p));
        expect(p.dist).toBeLessThanOrEqual(2);
      });

      it("eski (çok turlu) sohbet açılışta sona kaydırılır", async () => {
        const id = await searchConversation(3);
        await page.setViewport(vp);
        await open(`/sohbet/${id}`, 4500);
        const p = await pos();
        console.log(`[${vp.name}] çok turlu`, JSON.stringify(p));
        expect(p.dist).toBeLessThanOrEqual(NEAR);
      });

      it("kullanıcı açılışta kaydırınca yukarı çekilmez", async () => {
        const id = await searchConversation();
        await page.setViewport(vp);
        await page.goto(`${BASE}/sohbet/${id}`);
        await wait(250);
        await page.evaluate(
          "window.dispatchEvent(new WheelEvent('wheel', { deltaY: -50 })); window.scrollTo(0, 0); true",
        );
        await wait(3000);
        const p = await pos();
        console.log(`[${vp.name}] kullanıcı yukarı`, JSON.stringify(p));
        // İki yönlü: ne aşağı çekilmiş (y büyür) ne de başka yere atlamış olmalı; kullanıcı y=0'da bıraktı.
        expect(Math.abs(p.y - 0)).toBeLessThanOrEqual(2);
      });

      it("yerleştikten sonra gelen içerik (geç görsel) kaydırmayı oynatmaz", async () => {
        const id = await searchConversation();
        await page.setViewport(vp);
        await open(`/sohbet/${id}`, 5000);
        // Kullanıcı biraz yukarı çıkar (kaydırma devredilmiş), sonra üstte bir blok büyür.
        await page.evaluate("window.scrollTo(0, 200); true");
        await wait(300);
        const before = await pos();
        await page.evaluate(
          "(() => { const d = document.createElement('div'); d.style.height = '700px'; document.querySelector('main')?.appendChild(d); })()",
        );
        await wait(1500);
        const after = await pos();
        console.log(`[${vp.name}] geç içerik`, JSON.stringify({ before, after }));
        expect(Math.abs(after.y - before.y)).toBeLessThan(5);
      });

      it("geri/ileri ile dönüşte kaydırma konumu zorla alta çekilmez", async () => {
        const id = await searchConversation();
        await page.setViewport(vp);
        await open(`/sohbet/${id}`, 4500);
        await page.evaluate("window.scrollTo(0, 250); true");
        await wait(600);
        await page.goto(`${BASE}/hakkinda`);
        await wait(1500);
        await page.evaluate("history.back(); true");
        await wait(4500);
        const p = await pos();
        console.log(`[${vp.name}] geri dönüş`, JSON.stringify(p));
        // İki yönlü: bırakılan konum (250) korunur; alta çekilme de yukarı atlama da yakalanır.
        expect(Math.abs(p.y - 250)).toBeLessThanOrEqual(24);
      });
    });
  }
});
