/**
 * Sohbette internet ürün kartları (karar 0322, Faz C-2): çalışan yerel Next sunucusu + başsız Chrome (CDP).
 * GERÇEK SAĞLAYICI E2E DEĞİLDİR: sağlayıcı SAHTEDİR (fixture, bu test sürecinde); sunucuda SerpApi anahtarı YOKTUR,
 * yani sunucu tarafından yapılacak her gerçek sağlayıcı çağrısı "kullanılamıyor" döner. Gemini çağrılmaz (model sahte).
 *
 *   E2E_BASE_URL=http://localhost:3341 DATABASE_URL_OWNER=<yerel> REDIS_URL=<yerel> \
 *     pnpm --filter @arilla/web test:e2e chat-live-cards
 *
 * Sunucu `CHAT_DISCOVERY_ENABLED=true PRODUCT_ACCESS=open CHAT_LIVE_SEARCH=on CHAT_LIVE_OUTBOUND=on` ile açılmalı,
 * `SERPAPI_API_KEY` TANIMSIZ olmalıdır.
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  type ChatInterpreter,
  createConversation,
  defaultLiveSessionStore,
  generateRawToken,
  hashToken,
  loadConversation,
  processPendingTurn,
  resolveLiveChatLink,
  submitUserMessage,
} from "@arilla/core";
import { rejectAll, serializeConsent } from "@arilla/core/cookie-consent";
import { createDatabase } from "@arilla/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  reserveLiveCredits,
  settleLiveCredits,
} from "../../../packages/core/src/web-search/live-budget.ts";
import { fakeLiveRedis } from "../../../packages/core/src/web-search/live-test-helpers.ts";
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

// Yalnız bu test sürecinin yerel kullanıcı turu sınırı (üretim sınırları değişmez).
process.env.CHAT_TURNS_PER_HOUR = "200";
const BASE = requireLocal("E2E_BASE_URL").replace(/\/+$/, "");
requireLocal("REDIS_URL");
const CHROME = findChrome();
const TAG = `lvc${Date.now().toString(36)}`;
const db = createDatabase(requireLocal("DATABASE_URL_OWNER"));
const client = db.$client;
const SHOTS = process.env.E2E_SHOT_DIR;
const KEY = "SENTETIKANAHTAR0123456789abcdef";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const fixture = (name: string): string =>
  readFileSync(
    new URL(`../../../packages/core/src/web-search/serpapi/__fixtures__/${name}`, import.meta.url),
    "utf8",
  );

let userId = 0;
let sessionToken = "";
let browser: Browser | undefined;
let page: CdpPage;
let calls: string[] = [];
let advisorOn = false;
let advisorCalls = 0;
const fakeAdvisorClient = {
  modelVersion: "fake-model",
  async generateJson(_req: unknown, options?: { onCall?: (c: never) => void }) {
    advisorCalls++;
    options?.onCall?.({
      modelVersion: "fake-model",
      httpStatus: 200,
      usage: { inputTokens: 10, outputTokens: 5, thoughtTokens: 0, totalTokens: 15 },
    } as never);
    return {
      value: {
        summary: null,
        picks: [
          {
            item: "p1",
            label: "Öne çıkan seçim",
            reason: "Başlığa göre Kablosuz özelliği var.",
            caveat: null,
            evidence: [{ ref: "title", quote: "Kablosuz" }],
          },
        ],
        notes: [],
        advice: null,
        follow_ups: [],
      },
      usage: null,
      modelVersion: "fake-model",
    };
  },
};
let liveRedis = fakeLiveRedis();

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await client.query(sql, params)).rows as T[];
}

const NO_MODEL = {
  modelVersion: "e2e-fake",
  async interpret() {
    throw new Error("model çağrılmamalıydı");
  },
} as unknown as ChatInterpreter;

/** Sağlayıcı fixture'dır; ağ yok (`fetch` sahte). */
async function liveDeps() {
  const { createSerpApiProvider } = await import(
    "../../../packages/core/src/web-search/serpapi/provider.ts"
  );
  const fake = (async (input: URL | string) => {
    const url = new URL(String(input));
    const kind =
      url.pathname === "/account.json"
        ? "account"
        : url.searchParams.get("engine") === "google_immersive_product"
          ? "immersive"
          : "search";
    calls.push(kind);
    const body =
      kind === "account"
        ? fixture("account-free.json")
        : kind === "immersive"
          ? fixture("immersive-multi-store.json")
          : fixture("shopping-tr.json");
    return new Response(body, { status: 200 });
  }) as unknown as typeof fetch;
  return {
    env: {
      LIVE_SHOPPING_ENABLED: "true",
      SERPAPI_API_KEY: KEY,
      CHAT_LIVE_SEARCH: "on",
      CHAT_LIVE_USERS: "*",
      CHAT_LIVE_OUTBOUND: "on",
      ...(advisorOn
        ? {
            CHAT_LIVE_ADVISOR: "on",
            CHAT_ADVISOR: "on",
            CHAT_ADVISOR_CLAIMS: "off",
            CHAT_ADVISOR_USERS: String(userId),
          }
        : {}),
      // Kullanıcı başına saatlik üst sınır yerel testte birden çok senaryoyu engellemesin (sınırlar gevşetilmedi: yalnız bu test sürecinin sahte sağlayıcısı).
      LIVE_SHOPPING_USER_SEARCH_HOUR: "20",
      LIVE_SHOPPING_USER_RESOLVE_HOUR: "20",
    },
    provider: createSerpApiProvider({ apiKey: KEY, fetch: fake }),
    planGate: { check: async () => ({ ok: true as const }) },
    // Bellek içi bütçe ve kilit: gerçek Redis kotası tüketilmez.
    flight: {
      acquire: async () => true,
      release: async () => undefined,
    },
    budget: {
      reserve: (input: Parameters<typeof reserveLiveCredits>[0]) =>
        reserveLiveCredits(input, liveRedis.client),
      settle: (r: Parameters<typeof settleLiveCredits>[0], attempts: number) =>
        settleLiveCredits(r, attempts, liveRedis.client),
    },
    store: defaultLiveSessionStore(),
    ...(advisorOn ? { advisor: { client: fakeAdvisorClient as never } } : {}),
  };
}

async function liveConversation(text: string): Promise<string> {
  const created = await createConversation(db, { userId, message: text });
  if (created.status !== "created") throw new Error(`sohbet oluşmadı: ${created.status}`);
  const result = await processPendingTurn(db, {
    userId,
    conversationId: created.conversationId,
    interpreter: NO_MODEL,
    liveDeps: await liveDeps(),
  });
  if (result.status !== "answered") throw new Error(`tur: ${JSON.stringify(result)}`);
  return created.conversationId;
}

const bodyText = () => page.evaluate<string>("document.body.innerText");
async function until(check: () => Promise<boolean>, what: string, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await wait(200);
  }
  throw new Error(`zaman aşımı: ${what} :: ${(await bodyText()).slice(-500)}`);
}
async function shot(name: string): Promise<void> {
  if (!SHOTS) return;
  writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(await page.screenshot(), "base64"));
}
const clickButton = (label: string, index = 0) =>
  page.evaluate<boolean>(`(() => {
    const els = [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim().startsWith(${JSON.stringify(label)}));
    const el = els[${index}];
    if (!el) return false;
    el.click();
    return true;
  })()`);

beforeAll(async () => {
  if (!CHROME) return;
  const user = await q<{ id: string }>(
    "INSERT INTO app_user (email, role) VALUES ($1, 'user') RETURNING id",
    [`${TAG}@test.local`],
  );
  userId = Number(user[0]?.id);
  const token = generateRawToken();
  sessionToken = token;
  await q(
    "INSERT INTO session (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '2 hours')",
    [userId, hashToken(token)],
  );
  browser = await Browser.launch(CHROME);
  page = await browser.newPage();
  await page.setCookie(BASE, "session", token);
  await page.setCookie(BASE, "cookie_consent", encodeURIComponent(serializeConsent(rejectAll())));
});

afterAll(async () => {
  await browser?.close();
  if (userId) await q("DELETE FROM app_user WHERE id = $1", [userId]).catch(() => undefined);
  await client.end();
});

beforeEach(() => {
  // Her senaryo kendi sahte kredi bütçesiyle başlar (gerçek sınırlar gevşetilmez).
  liveRedis = fakeLiveRedis();
});

describe.skipIf(!CHROME)("sohbette internet kartları (fixture, tarayıcı)", () => {
  it("ilk mesaj internet araması: kartlar katalogdan AYRI etiketli görünür, eksik işlev yok", async () => {
    calls = [];
    const id = await liveConversation("İnternette kablosuz kulaklık ara");
    expect(calls).toEqual(["search"]);
    await page.goto(`${BASE}/sohbet/${id}`);
    await until(async () => (await bodyText()).includes("İnternetten"), "internet kartları");
    const text = await bodyText();
    expect(text).toMatch(/İnternette \d+ ürün buldum/);
    expect(text).toContain("Ornek Marka X100");
    expect(text).toContain("listedeki fiyat");
    expect(text).toContain("katalogda yok");
    // eksik işlevler çalışıyor gibi sunulmaz
    expect(text).not.toMatch(/Karşılaştır|Benzerlerini/);
    expect(text).not.toMatch(/satın al|dupe|ucuz/i);
    // kartlar katalog ürün bağlantısı DEĞİL
    const hrefs = await page.evaluate<string[]>(
      "[...document.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '').filter((h) => h.startsWith('/git/') || h.startsWith('/urun'))",
    );
    expect(hrefs).toEqual([]);
    await shot("01-live-cards");
  });

  it("tıklama anı çözümleme: çözümlenmiş kart bağlantı, güncel fiyat ve etiketli diğer satıcıları gösterir", async () => {
    calls = [];
    const id = await liveConversation("İnternetten kablosuz kulaklık araştır");
    const view = await loadConversation(db, { userId, conversationId: id });
    const last = view?.messages.at(-1);
    const refs =
      last?.role === "assistant" && last.kind === "notice" ? (last.live?.refs ?? []) : [];
    expect(refs.length).toBeGreaterThan(0);
    // Test süreci (sahte sağlayıcı) çözümlemeyi önceden yapar; sunucu depodan okur, sağlayıcıya gitmez.
    let prepared = 0;
    for (const ref of refs) {
      const out = await resolveLiveChatLink(
        db,
        { userId, conversationId: id, ref },
        await liveDeps(),
      );
      if (out.status === "ok") prepared++;
    }
    expect(prepared).toBeGreaterThan(0);
    await page.goto(`${BASE}/sohbet/${id}`);
    await until(async () => (await bodyText()).includes("İnternetten"), "kartlar");
    await wait(3000); // hidrasyon
    const x100Index = await page.evaluate<number>(
      "[...document.querySelectorAll('li')].filter((li) => li.textContent?.includes('Mağaza bağlantısını getir')).findIndex((li) => li.textContent?.includes('X100'))",
    );
    expect(x100Index).toBeGreaterThanOrEqual(0);
    const before = calls.length;
    expect(await clickButton("Mağaza bağlantısını getir", x100Index)).toBe(true);
    await until(async () => (await bodyText()).includes("Mağazada aç"), "çözümlenen bağlantı");
    const text = await bodyText();
    expect(text).toContain("Ornek Magaza");
    expect(text).toContain("Aynı üründe diğer satıcılar");
    // mağaza adresi sayfada HİÇ yok: yalnız kayıtlı çıkış yolu
    const html = await page.evaluate<string>("document.documentElement.outerHTML");
    expect(html).not.toContain("ornekmagaza.example");
    const goPaths = await page.evaluate<string[]>(
      "[...document.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '').filter((h) => h.startsWith('/git/x/'))",
    );
    expect(goPaths.length).toBeGreaterThan(1); // listedeki mağaza + etiketli alternatifler
    const rel = await page.evaluate<string>(
      "document.querySelector('a[href^=\"/git/x/\"]')?.getAttribute('rel') ?? ''",
    );
    expect(rel).toContain("nofollow");
    expect(rel).toContain("noopener");
    // Tıklama: sunucu 302 ile doğrulanmış mağaza adresine yönlendirir ve external_click yazar.
    const cookie = `session=${sessionToken}; cookie_consent=${encodeURIComponent(serializeConsent(rejectAll()))}`;
    const rowsBefore = await q<{ n: number }>(
      "SELECT count(*)::int AS n FROM external_click WHERE user_id = $1",
      [userId],
    );
    const go = await fetch(`${BASE}${goPaths[0]}`, { redirect: "manual", headers: { cookie } });
    expect(go.status).toBe(302);
    expect(go.headers.get("location")).toBe(
      "https://www.ornekmagaza.example/urun/ornek-marka-x100-siyah-1001?variant=77",
    );
    const rowsAfter = await q<{ n: number }>(
      "SELECT count(*)::int AS n FROM external_click WHERE user_id = $1",
      [userId],
    );
    expect(Number(rowsAfter[0]?.n)).toBe(Number(rowsBefore[0]?.n) + 1);
    // Önyükleme/HEAD tüketmez; aynı jeton ikinci kez kullanılamaz.
    const again = await fetch(`${BASE}${goPaths[0]}`, { redirect: "manual", headers: { cookie } });
    expect(again.status).toBe(410);
    // Oturumsuz ve uydurma jeton yönlendirmez.
    const anon = await fetch(`${BASE}${goPaths[1]}`, { redirect: "manual" });
    expect(anon.headers.get("location") ?? "").not.toContain("ornekmagaza");
    const fake = await fetch(`${BASE}/git/x/${goPaths[0]?.split("/")[3]}/${"A".repeat(24)}`, {
      redirect: "manual",
      headers: { cookie },
    });
    expect([404, 410]).toContain(fake.status);
    expect(calls.length).toBe(before); // tıklamada sağlayıcıya çıkılmadı (depodan)
    await page.evaluate(
      "document.querySelector('[role=status]')?.scrollIntoView({ block: 'center' })",
    );
    await wait(400);
    await shot("02-live-link-resolved");
  });

  it("çözümlenmemiş kartta sunucu sağlayıcıya çıkamaz (anahtar yok): dürüst hata, bağlantı yok", async () => {
    const id = await liveConversation("İnternette kablosuz kulaklık ara");
    await page.goto(`${BASE}/sohbet/${id}`);
    await until(async () => (await bodyText()).includes("İnternetten"), "kartlar");
    await wait(3000); // hidrasyon
    expect(await clickButton("Mağaza bağlantısını getir", 0)).toBe(true);
    await until(
      async () => /kullanılamıyor|çözümlenemedi|kota/.test(await bodyText()),
      "dürüst hata metni",
    );
    expect(await bodyText()).not.toContain("Mağazada aç");
    await shot("03-live-link-unavailable");
  });

  it("süresi dolan oturum: kartların yerine dürüst 'süresi doldu' notu", async () => {
    const id = await liveConversation("İnternette kablosuz kulaklık ara");
    const { getRedis } = await import("../../../packages/core/src/redis/client.ts");
    const keys = await getRedis().keys(`chatlive:${id}:*`);
    expect(keys.length).toBeGreaterThan(0);
    await getRedis().del(...keys);
    await page.goto(`${BASE}/sohbet/${id}`);
    await until(async () => (await bodyText()).includes("süresi doldu"), "süresi doldu notu");
    expect(await bodyText()).not.toContain("Mağaza bağlantısını getir");
    await shot("04-live-expired");
  });

  it("takip: karşılaştırma tablosu, süzgeç ve değerlendirme; 'bilinmiyor' yazılır, uydurma özellik yok", async () => {
    calls = [];
    const id = await liveConversation("İnternette kablosuz kulaklık ara");
    const afterSearch = calls.length;
    for (const text of [
      "ilk ikisini karşılaştır",
      "hangisini almalıyım?",
      "siyah olanları göster",
    ]) {
      const sent = await submitUserMessage(db, {
        userId,
        conversationId: id,
        request: { kind: "text", text },
      });
      if (sent.status !== "queued") throw new Error(`gönderilemedi: ${sent.status}`);
      const r = await processPendingTurn(db, {
        userId,
        conversationId: id,
        interpreter: NO_MODEL,
        liveDeps: await liveDeps(),
      });
      if (r.status !== "answered") throw new Error(`tur: ${JSON.stringify(r)}`);
    }
    expect(calls.length).toBe(afterSearch); // sağlayıcıya gidilmedi
    await page.goto(`${BASE}/sohbet/${id}`);
    await until(async () => (await bodyText()).includes("Karşılaştırma"), "karşılaştırma tablosu");
    const text = await bodyText();
    expect(text).toContain("Listedeki fiyat");
    expect(text).toContain("bilinmiyor");
    expect(text).toMatch(/Teknik özellikler .* bulunmuyor/);
    expect(text).toMatch(/ilan edemem/);
    expect(text).toMatch(/Süzgeci uyguladım/);
    expect(text).not.toMatch(/satın al|dupe|ucuz/i);
    await shot("06-live-follow");
  });

  it("AI danışman: 'Hangisini almalıyım?' doğrulanmış değerlendirmeyi kaynak etiketiyle gösterir; kapalıyken dürüst not", async () => {
    calls = [];
    advisorCalls = 0;
    advisorOn = true;
    const id = await liveConversation("İnternette kablosuz kulaklık ara");
    const afterSearch = calls.length;
    for (const text of ["Hangisini almalıyım?", "hangisi daha ucuz"]) {
      const sent = await submitUserMessage(db, {
        userId,
        conversationId: id,
        request: { kind: "text", text },
      });
      if (sent.status !== "queued") throw new Error(`gönderilemedi: ${sent.status}`);
      const r = await processPendingTurn(db, {
        userId,
        conversationId: id,
        interpreter: NO_MODEL,
        liveDeps: await liveDeps(),
      });
      if (r.status !== "answered") throw new Error(`tur: ${JSON.stringify(r)}`);
    }
    advisorOn = false;
    expect(advisorCalls).toBe(1); // yalnız tavsiye sorusu modele gitti
    expect(calls.length).toBe(afterSearch);
    await page.goto(`${BASE}/sohbet/${id}`);
    await until(async () => (await bodyText()).includes("Yapay zekâ değerlendirmesi"), "AI bloğu");
    const text = await bodyText();
    expect(text).toContain("Başlığa göre Kablosuz özelliği var.");
    expect(text).toContain("İnternetten");
    expect(text).toMatch(/teknik özellik ya da stok bilgisi yoktur/);
    expect(text).not.toMatch(/satın al|dupe|ucuz yap/i);
    const marked = await page.evaluate<number>(
      "document.querySelectorAll('[data-ai-pick]').length",
    );
    expect(marked).toBe(1);
    await page.evaluate(
      "document.querySelector('[data-ai-pick]')?.scrollIntoView({ block: 'center' })",
    );
    await wait(400);
    await shot("07-live-ai-advisor");

    // bayrak kapalıyken aynı soru: dürüst 'hazırlanamadı' notu, model yok
    const off = await liveConversation("İnternette kablosuz kulaklık ara");
    const sent2 = await submitUserMessage(db, {
      userId,
      conversationId: off,
      request: { kind: "text", text: "Hangisini almalıyım?" },
    });
    if (sent2.status !== "queued") throw new Error("gönderilemedi");
    await processPendingTurn(db, {
      userId,
      conversationId: off,
      interpreter: NO_MODEL,
      liveDeps: await liveDeps(),
    });
    expect(advisorCalls).toBe(1);
    await page.goto(`${BASE}/sohbet/${off}`);
    await until(async () => (await bodyText()).includes("hazırlanamadı"), "dürüst not");
  });

  it("normal katalog sohbeti bayrak açıkken bozulmaz: canlı kart yok, sağlayıcıya gidilmez", async () => {
    const created = await createConversation(db, { userId, message: "iphone 17" });
    if (created.status !== "created") throw new Error("sohbet oluşmadı");
    const interpreter = {
      modelVersion: "e2e-fake",
      async interpret() {
        return {
          value: {
            action: "search",
            message: "Aşağıda arıyorum.",
            question: null,
            intent: { reset: false, clear: false, remove: [], query: "iphone 17" },
          },
          usage: { inputTokens: 5, outputTokens: 5, thoughtTokens: 0, totalTokens: 10 },
          modelVersion: "e2e-fake",
        };
      },
    } as unknown as ChatInterpreter;
    calls = [];
    const result = await processPendingTurn(db, {
      userId,
      conversationId: created.conversationId,
      interpreter,
      liveDeps: await liveDeps(),
    });
    expect(result.status).toBe("answered");
    const sent = await submitUserMessage(db, {
      userId,
      conversationId: created.conversationId,
      request: { kind: "text", text: "siyah olsun" },
    });
    expect(sent.status).toBe("queued");
    expect(calls).toEqual([]);
    await page.goto(`${BASE}/sohbet/${created.conversationId}`);
    await wait(2500);
    expect(await bodyText()).not.toContain("İnternetten");
    await shot("05-catalog-unchanged");
  });
});
