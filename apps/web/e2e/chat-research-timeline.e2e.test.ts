/**
 * Canlı araştırma çizelgesi (karar 0266): çalışan `next start` + gerçek başsız Chrome (CDP). Yalnızca YEREL
 * veritabanı/Redis/sunucu; model SAHTEDİR (test sürecindeki turlar) ve sunucuda model anahtarı yoktur.
 *
 * İki sunucu aynı build ile açılır:
 *   açık : CHAT_DISCOVERY_ENABLED=true CHAT_UX_V2=true CHAT_TURN_V3=true CHAT_SSE=on PRODUCT_ACCESS=open CHAT_RESEARCH_TIMELINE=on
 *   kapalı: aynısı, CHAT_RESEARCH_TIMELINE verilmeden
 *
 *   E2E_BASE_URL=http://127.0.0.1:3341 E2E_BASE_URL_OFF=http://127.0.0.1:3342 DATABASE_URL_OWNER=<yerel> \
 *   REDIS_URL=<yerel> CHROME_PATH=<chrome> [E2E_SHOTS=<klasör>] pnpm --filter @arilla/web test:e2e chat-research-timeline
 *
 * Tarayıcı sunucuya test içi bir vekil üzerinden bağlanır: SSE istekleri sayılır ve istenince GERÇEKTEN koparılır.
 * Ara aşamalar, ilgili tablo kısa süre kilitlenerek gözlenir (uygulama koduna test kancası eklenmez).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import {
  type ChatInterpreter,
  createConversation,
  generateRawToken,
  hashToken,
  processPendingTurn,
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
const TAG = `rtl${Date.now().toString(36)}`;
const PRODUCT_COUNT = 12;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const usage = { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 };
const TIMELINE = 'section[aria-label="Araştırma adımları"]';

/** SSE'yi sayan ve koparabilen yerel vekil (yalnız bu test). */
class SseProxy {
  sseRequests: string[] = [];
  blockSse = false;
  private readonly open = new Set<ServerResponse>();
  private constructor(
    private readonly server: Server,
    readonly url: string,
  ) {}
  static async start(target: string): Promise<SseProxy> {
    const t = new URL(target);
    let proxy: SseProxy;
    const server = createServer((req, res) => {
      const isSse = (req.url ?? "").includes("/olaylar");
      if (isSse) {
        proxy.sseRequests.push(req.url ?? "");
        if (proxy.blockSse) {
          res.destroy();
          return;
        }
        proxy.open.add(res);
        res.on("close", () => proxy.open.delete(res));
      }
      const upstream = httpRequest(
        { host: t.hostname, port: t.port, method: req.method, path: req.url, headers: req.headers },
        (up) => {
          res.writeHead(up.statusCode ?? 502, up.headers);
          up.pipe(res);
        },
      );
      upstream.on("error", () => res.destroy());
      res.on("close", () => upstream.destroy());
      req.pipe(upstream);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as { port: number };
    proxy = new SseProxy(server, `http://127.0.0.1:${address.port}`);
    return proxy;
  }
  cutSse(): number {
    const n = this.open.size;
    for (const res of this.open) res.destroy();
    this.open.clear();
    return n;
  }
  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }
}

let db: ReturnType<typeof createDatabase>;
let userId = 0;
let token = "";
let merchantId = 0;
const productIds: number[] = [];
let browser: Browser;
let page: CdpPage;
let on: SseProxy;
let off: SseProxy;

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.$client.query(sql, params)).rows as T[];
}

/** Tabloyu ayrı bir bağlantıda kilitler; dönen fonksiyon kilidi bırakır. */
async function lock(
  table: "product" | "chat_turn_event" | "conversation",
  mode = "ACCESS EXCLUSIVE",
) {
  const client = await db.$client.connect();
  await client.query("BEGIN");
  await client.query(`LOCK TABLE ${table} IN ${mode} MODE`);
  let released = false;
  return async () => {
    if (released) return;
    released = true;
    await client.query("COMMIT");
    client.release();
  };
}

/** Kapı açılana kadar bekleyen sahte yorumlayıcı. */
function gated(query: string, fail = false) {
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  let entered: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const interpreter: ChatInterpreter = {
    modelVersion: "e2e-fake",
    async interpret() {
      entered();
      await gate;
      if (fail) throw Object.assign(new Error("timeout"), { code: "timeout" });
      return {
        value: {
          action: "search",
          message: "Aşağıda arıyorum.",
          question: null,
          intent: { reset: false, clear: false, remove: [], query },
        },
        usage,
        modelVersion: "e2e-fake",
      };
    },
  };
  return { interpreter, open: () => open(), started };
}

async function startTurn(query: string, fail = false) {
  const created = await createConversation(db, { userId, message: query });
  if (created.status !== "created") throw new Error(created.status);
  const g = gated(query, fail);
  const done = processPendingTurn(db, {
    userId,
    conversationId: created.conversationId,
    interpreter: g.interpreter,
  });
  await g.started; // tur kirası alındı: sunucu aynı turu ikinci kez çalıştıramaz
  return { conversationId: created.conversationId, release: g.open, done };
}

const text = () => page.evaluate<string>("document.body.innerText");
const timelines = (where: "all" | "live" | "thread" = "all") =>
  page.evaluate<string[]>(`[...document.querySelectorAll('${TIMELINE}')]
    .filter((s) => ${where === "all" ? "true" : where === "live" ? "!s.closest('[role=\"log\"]')" : "!!s.closest('[role=\"log\"]')"})
    .map((s) => s.textContent)`);
const cards = () =>
  page.evaluate<number>(
    `new Set([...document.querySelectorAll('a[href^="/urun/${TAG}-"]')].map((a) => a.getAttribute('href'))).size`,
  );

async function until(check: () => Promise<boolean>, what: string, ms = 30_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check().catch(() => false)) return;
    await wait(150);
  }
  await shot(`hata-${what.replace(/[^a-z0-9]+/gi, "-")}`).catch(() => {});
  const html = await page.evaluate<string>(
    "document.body.innerHTML.length + ' ' + location.pathname",
  );
  throw new Error(`zaman aşımı: ${what} :: ${html} :: ${(await text()).slice(-600)}`);
}
async function shot(name: string): Promise<void> {
  if (!SHOTS) return;
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(await page.screenshot(), "base64"));
}
async function visit(base: SseProxy, conversationId: string): Promise<void> {
  await page.setCookie(base.url, "session", token);
  await page.setCookie(
    base.url,
    "cookie_consent",
    encodeURIComponent(serializeConsent(rejectAll())),
  );
  await page.send("Page.navigate", { url: `${base.url}/sohbet/${conversationId}` });
}
const desktop = () => page.setViewport({ width: 1280, height: 900 });
const mobile = () => page.setViewport({ width: 390, height: 844, touch: true });
const noOverflow = () =>
  page.evaluate<boolean>("document.documentElement.scrollWidth <= window.innerWidth");
const eventsOf = (conversationId: string) =>
  q<{ kind: string; payload: Record<string, unknown> }>(
    `SELECT e.kind, e.payload FROM chat_turn_event e JOIN chat_turn t ON t.id = e.turn_id
      WHERE t.conversation_id = $1 ORDER BY t.created_at, e.event_seq`,
    [conversationId],
  );

beforeAll(async () => {
  if (!CHROME || !ON) return;
  // Test sürecindeki turlar sunucuyla aynı olay üretimini yapsın.
  process.env.CHAT_DISCOVERY_ENABLED = "true";
  process.env.CHAT_TURN_V3 = "true";
  process.env.CHAT_SSE = "on";
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  db = createDatabase(requireLocal("DATABASE_URL_OWNER"));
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
  const m = await q<{ id: string }>(
    `INSERT INTO merchant (slug, name, domain, source_type, trust_score) VALUES ($1, 'Test Mağaza', $2, 'xml_feed', 80) RETURNING id`,
    [`${TAG}-m`, `${TAG}.test`],
  );
  merchantId = Number(m[0]?.id);
  for (let i = 0; i < PRODUCT_COUNT; i++) {
    const slug = `${TAG}-p${i}`;
    const title = `${TAG} lamba modeli ${i}`;
    const price = 10_000 + i * 1_000;
    const product = await q<{ id: string }>(
      `INSERT INTO product (slug, title, min_price, primary_image_url, offer_count) VALUES ($1, $2, $3, $4, 1) RETURNING id`,
      [slug, title, price, `https://img.test/${slug}.jpg`],
    );
    const id = Number(product[0]?.id);
    productIds.push(id);
    await q(
      `INSERT INTO offer (merchant_id, product_id, external_id, url, title_raw, current_price, in_stock) VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
      [merchantId, id, `${slug}-o`, `https://${TAG}.test/${slug}`, title, price],
    );
  }
  on = await SseProxy.start(ON);
  off = await SseProxy.start(OFF);
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await desktop();
});

afterAll(async () => {
  await browser?.close();
  await on?.close();
  await off?.close();
  if (!db) return;
  if (productIds.length > 0) {
    await q("DELETE FROM offer WHERE product_id = ANY($1)", [productIds]);
    await q("DELETE FROM product WHERE id = ANY($1)", [productIds]);
  }
  if (merchantId) await q("DELETE FROM merchant WHERE id = $1", [merchantId]);
  if (userId) {
    await q("DELETE FROM api_usage WHERE user_id = $1", [userId]);
    await q("DELETE FROM app_user WHERE id = $1", [userId]);
  }
  await db.$client.end();
});

describe.skipIf(!CHROME || !ON)("canlı araştırma çizelgesi (gerçek Next + Chrome)", () => {
  let completedId = "";

  it("canlı akış: yalnız gerçekleşen aşamalar, tek SSE bağlantısı, mobil/masaüstü, tamamlanma", async () => {
    on.sseRequests = [];
    const turn = await startTurn(`${TAG} lamba`);
    completedId = turn.conversationId;
    await visit(on, turn.conversationId);
    await until(async () => on.sseRequests.length === 1, "SSE açıldı");
    expect(await timelines()).toEqual([]); // olay yokken uydurma aşama yok
    await shot("01-olay-yok-mevcut-bekleme-satiri");
    const unlock = await lock("product"); // arama bekler: ara aşama gözlenir
    try {
      turn.release();
      await until(
        async () => (await timelines("live")).join().includes("Katalogda arıyorum"),
        "arama aşaması",
      );
      const live = (await timelines("live")).join();
      expect(live).toContain("İsteğini anladım");
      expect(live).not.toContain("listelendi");
      expect(live).not.toContain("Tamamlandı");
      await shot("02-canli-arama-masaustu");
      await mobile();
      await wait(300);
      expect(await noOverflow()).toBe(true);
      await shot("03-canli-arama-mobil");
      await desktop();
    } finally {
      await unlock();
    }
    await turn.done;
    await until(
      async () => (await timelines("thread")).join().includes("Araştırma tamamlandı"),
      "tamamlanmış çizelge",
    );
    await until(async () => (await cards()) > 0, "ürün kartları");
    expect(await timelines()).toHaveLength(1); // canlı kopya kalmaz
    expect(on.sseRequests).toHaveLength(1);
    const events = await eventsOf(turn.conversationId);
    const count = events.find((e) => e.kind === "results")?.payload.count;
    expect(events.map((e) => e.kind)).toEqual(["stage", "stage", "results", "done"]);
    // Sayı = sunucunun listelediği sonuç sayısı (olay yükü), ekrandaki metinle aynı.
    expect((await timelines()).join()).toContain(`${count} ürün listelendi`);
    expect(count).toBe(PRODUCT_COUNT);
    await shot("04-tamamlandi-daraltilmis-masaustu");
    expect(
      await page.evaluate<boolean>(`!document.querySelector('${TIMELINE} details').open`),
    ).toBe(true);
    await page.click(`${TIMELINE} summary`);
    await shot("05-tamamlandi-acik-masaustu");
    await mobile();
    await wait(300);
    expect(await noOverflow()).toBe(true);
    await shot("06-tamamlandi-acik-mobil");
    await desktop();
  }, 90_000);

  it("sayfa yenileme: çizelge kalıcı olaylardan geri gelir, yeni SSE açılmaz", async () => {
    on.sseRequests = [];
    await visit(on, completedId);
    await until(
      async () => (await timelines("thread")).join().includes("Araştırma tamamlandı"),
      "kalıcı çizelge",
    );
    expect(on.sseRequests).toHaveLength(0);
  }, 60_000);

  it("ilk ürün sonuçları çizelgeyi beklemez (olay tablosu kilitliyken kartlar gelir)", async () => {
    const unlock = await lock("chat_turn_event");
    try {
      await visit(on, completedId);
      await until(async () => (await cards()) > 0, "kartlar, çizelge beklenirken", 20_000);
      expect(await timelines()).toEqual([]);
    } finally {
      await unlock();
    }
    await until(async () => (await timelines()).length === 1, "çizelge sonradan akar");
  }, 60_000);

  it("mobil taze yükleme: taşma yok; kart yerleşimi bayrak açık ve kapalıda aynı", async () => {
    const layout = () =>
      page.evaluate<number[][]>(
        `[...new Map([...document.querySelectorAll('a[href^="/urun/${TAG}-"]')].map((a) => [a.getAttribute('href'), a.closest('li') ?? a])).values()]
          .slice(0, 4).map((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width)]; })`,
      );
    await mobile();
    try {
      await visit(off, completedId);
      await until(async () => (await cards()) > 0, "kapalı: kartlar");
      await wait(2500);
      const offLayout = await layout();
      await shot("15-mobil-taze-bayrak-kapali");
      await visit(on, completedId);
      await until(
        async () => (await cards()) > 0 && (await timelines()).length === 1,
        "açık: kartlar ve çizelge",
      );
      await wait(2500);
      expect(await noOverflow()).toBe(true);
      expect(await layout()).toEqual(offLayout);
      await shot("16-mobil-taze-bayrak-acik");
    } finally {
      await desktop();
    }
  }, 60_000);

  it("takip mesajı beklenirken önceki turun çizelgesi canlı alanda gösterilmez", async () => {
    await visit(on, completedId);
    await until(async () => (await cards()) > 0, "sayfa hazır");
    await wait(1500); // istemci bileşeni etkinleşsin
    const unlock = await lock("conversation", "EXCLUSIVE");
    try {
      await page.evaluate("document.querySelector('textarea').focus()");
      await page.send("Input.insertText", { text: "daha uygun olanlar" });
      await wait(200);
      await page.press("Enter");
      await until(
        async () => (await text()).includes("daha uygun olanlar"),
        "mesaj gönderildi",
        10_000,
      );
      await wait(800);
      expect(await timelines("live")).toEqual([]);
      await shot("07-takip-mesaji-beklerken");
    } finally {
      await unlock();
    }
  }, 60_000);

  it("boş sonuç: 'listelenemedi' + tamamlandı; hata gösterilmez", async () => {
    const turn = await startTurn("qqzxvyokboyle wwkjh");
    turn.release();
    await turn.done;
    await visit(on, turn.conversationId);
    await until(async () => (await timelines()).length === 1, "boş sonuç çizelgesi");
    const t = (await timelines()).join();
    const count = (await eventsOf(turn.conversationId)).find((e) => e.kind === "results")?.payload
      .count;
    expect(count).toBe(0);
    expect(t).toContain("Eşleşen ürün listelenemedi");
    expect(t).not.toContain("tamamlanamadı, ");
    await page.click(`${TIMELINE} summary`);
    await shot("08-bos-sonuc");
  }, 60_000);

  it("model zaman aşımı: canlı çizelge 'tamamlanamadı' der, ardından mevcut hata akışı", async () => {
    on.sseRequests = [];
    const turn = await startTurn(`${TAG} lamba`, true);
    await visit(on, turn.conversationId);
    await until(async () => on.sseRequests.length === 1, "SSE açıldı");
    await wait(600);
    turn.release();
    const result = await turn.done;
    expect(result.status).not.toBe("answered");
    const events = await eventsOf(turn.conversationId);
    expect(events.at(-1)).toMatchObject({ kind: "done", payload: { outcome: "failed" } });
    await until(
      async () => (await timelines("live")).join().includes("Araştırma tamamlanamadı"),
      "başarısız çizelge",
      10_000,
    );
    await shot("09-zaman-asimi-canli");
    // Mevcut davranış: kurtarma denemesi ve hata görünümü; canlı çizelge ekranda asılı kalmaz.
    await until(
      async () => (await timelines("live")).length === 0,
      "hata görünümüne geçiş",
      40_000,
    );
    await shot("10-zaman-asimi-hata-gorunumu");
  }, 90_000);

  it("SSE ortada kopar: tek bağlantı, yoklamaya düşer, terminal durum kaybolmaz", async () => {
    on.sseRequests = [];
    const turn = await startTurn(`${TAG} lamba`);
    await visit(on, turn.conversationId);
    await until(async () => on.sseRequests.length === 1, "SSE açıldı");
    const unlock = await lock("product");
    try {
      turn.release();
      await until(
        async () => (await timelines("live")).join().includes("Katalogda arıyorum"),
        "arama aşaması",
      );
      expect(on.cutSse()).toBe(1);
      // Yoklama yazılmış yanıtı görür: mevcut tasarım canlı alanı yanıt önizlemesi + iskeletle değiştirir.
      await until(
        async () => (await text()).includes("Aşağıda arıyorum."),
        "yoklama yanıtı gösterdi",
        15_000,
      );
      expect((await timelines("live")).join()).not.toContain("listelendi");
      await shot("11-sse-kopuk-yoklama");
    } finally {
      await unlock();
    }
    await turn.done;
    await until(
      async () => (await timelines("thread")).join().includes("Araştırma tamamlandı"),
      "yoklama sonrası tamamlanmış çizelge",
    );
    expect((await timelines()).join()).toContain(`${PRODUCT_COUNT} ürün listelendi`);
    expect(on.sseRequests).toHaveLength(1); // yeniden bağlanma/ikinci akış yok
  }, 90_000);

  it("SSE hiç açılamaz: mevcut bekleme satırı + yoklama; sonuç ve kalıcı çizelge gelir", async () => {
    on.sseRequests = [];
    on.blockSse = true;
    try {
      const turn = await startTurn(`${TAG} lamba`);
      await visit(on, turn.conversationId);
      await until(async () => on.sseRequests.length >= 1, "SSE denendi");
      await wait(1200);
      expect(await timelines()).toEqual([]);
      turn.release();
      await turn.done;
      await until(async () => (await timelines("thread")).length === 1, "kalıcı çizelge");
      await until(async () => (await cards()) > 0, "kartlar");
    } finally {
      on.blockSse = false;
    }
  }, 90_000);

  it("eski sohbet (tur olayı yok): çizelge çizilmez, sonuçlar normal", async () => {
    const created = await createConversation(db, { userId, message: `${TAG} lamba` });
    if (created.status !== "created") throw new Error(created.status);
    const g = gated(`${TAG} lamba`);
    g.open();
    process.env.CHAT_TURN_V3 = "";
    try {
      const r = await processPendingTurn(db, {
        userId,
        conversationId: created.conversationId,
        interpreter: g.interpreter,
      });
      expect(r.status).toBe("answered");
    } finally {
      process.env.CHAT_TURN_V3 = "true";
    }
    expect(await eventsOf(created.conversationId)).toEqual([]);
    await visit(on, created.conversationId);
    await until(async () => (await cards()) > 0, "eski sohbet kartları");
    expect(await timelines()).toEqual([]);
    await shot("12-eski-sohbet");
  }, 60_000);

  it("bayrak KAPALI: mevcut bekleme satırı, aynı tek SSE, hiçbir yerde çizelge yok", async () => {
    off.sseRequests = [];
    const turn = await startTurn(`${TAG} lamba`);
    await visit(off, turn.conversationId);
    await until(async () => off.sseRequests.length === 1, "SSE açıldı (mevcut davranış)");
    const unlock = await lock("product");
    try {
      turn.release();
      await wait(2500);
      expect(await timelines()).toEqual([]);
      await shot("13-bayrak-kapali-bekleme");
    } finally {
      await unlock();
    }
    await turn.done;
    await until(async () => (await cards()) > 0, "kartlar");
    expect(await timelines()).toEqual([]);
    expect(off.sseRequests).toHaveLength(1);
    await shot("14-bayrak-kapali-sonuc");
  }, 90_000);
});
