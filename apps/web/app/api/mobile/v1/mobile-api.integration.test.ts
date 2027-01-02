/**
 * Mobil API sınırı (karar 0345): bayrak, Bearer yetkisi, sahiplik, tek kullanımlık giriş kodu ve
 * mağaza çıkışının tıklama kaydı. Gerçek yerel Postgres ve Redis; uzak adres görülürse test durur.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  createSessionForUser,
  issueMobileAuthCode,
  type MobileSettings,
  setMobileAiConsent,
} from "@arilla/core";
import { createDatabase, getDatabase } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { legacyViolations } from "./_lib/legacy-contract.ts";
import { DELETE, GET, PATCH, POST } from "./[...path]/route.ts";

vi.mock("next/server", () => ({ after: () => {} }));

function assertLocal(name: string): string {
  const url = process.env[name];
  if (!url) throw new Error(`${name} tanımlı değil`);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) {
    throw new Error(`${name} yerel değil; bu test yalnızca yerel veritabanında çalışır.`);
  }
  return url;
}

const HANDLERS = { GET, POST, PATCH, DELETE };
const AGENT = "ManiCepte/1.0.0 (android 36) Mobile";

async function call(
  method: keyof typeof HANDLERS,
  path: string,
  options: { token?: string; body?: unknown; agent?: string; client?: string } = {},
) {
  const headers: Record<string, string> = { "user-agent": options.agent ?? AGENT };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.client) headers["x-manicepte-client"] = options.client;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const response = await HANDLERS[method](
    new Request(`http://localhost/api/mobile/v1/${path}`, {
      method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    }),
    { params: Promise.resolve({ path: (path.split("?")[0] as string).split("/") }) },
  );
  return { status: response.status, data: await response.json().catch(() => null) };
}

describe("mobile API", () => {
  let owner: ReturnType<typeof createDatabase>["$client"];
  const users: number[] = [];
  let alice = "";
  let bob = "";

  async function newUser(): Promise<{ id: number; token: string }> {
    const email = `mobile-${randomBytes(6).toString("hex")}@example.test`;
    const { rows } = await owner.query(
      "INSERT INTO app_user (email) VALUES ($1) RETURNING id::int AS id",
      [email],
    );
    const id = rows[0].id as number;
    users.push(id);
    const token = await getDatabase().transaction((tx) =>
      createSessionForUser(tx, {
        userId: id,
        role: "user",
        isNewUser: false,
        provider: "email",
        ip: null,
        userAgent: AGENT,
      }),
    );
    // Yapay zekâ izni verilmiş hesap; izinsiz durum ayrı testte.
    await setMobileAiConsent(getDatabase(), id, true);
    return { id, token };
  }

  beforeAll(async () => {
    assertLocal("DATABASE_URL");
    assertLocal("REDIS_URL");
    owner = createDatabase(assertLocal("DATABASE_URL_OWNER")).$client;
    vi.stubEnv("MOBILE_API_ENABLED", "true");
    vi.stubEnv("CHAT_DISCOVERY_ENABLED", "true");
    alice = (await newUser()).token;
    bob = (await newUser()).token;
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await owner.query("DELETE FROM app_user WHERE id = ANY($1)", [users]);
    await owner.end();
  });

  it("answers 404 everywhere while the flag is off", async () => {
    vi.stubEnv("MOBILE_API_ENABLED", "");
    expect((await call("GET", "config")).status).toBe(404);
    expect((await call("GET", "me", { token: alice })).status).toBe(404);
    vi.stubEnv("MOBILE_API_ENABLED", "true");
    expect((await call("GET", "config")).status).toBe(200);
  });

  it("requires a valid bearer token on private endpoints", async () => {
    expect((await call("GET", "me")).status).toBe(401);
    expect((await call("GET", "chats", { token: "x".repeat(40) })).status).toBe(401);
    expect((await call("GET", "me", { token: alice })).status).toBe(200);
  });

  it("starts no model turn without the recorded AI consent (decision 0403)", async () => {
    const user = await newUser();
    await call("POST", "me/consents", {
      token: user.token,
      body: { kind: "aiChat", granted: false },
    });
    const body = { message: "kask arıyorum", requestKey: randomBytes(16).toString("hex") };
    const refused = await call("POST", "chats", { token: user.token, body });
    expect(refused).toMatchObject({ status: 409, data: { error: "consent_required" } });
    await call("POST", "me/consents", {
      token: user.token,
      body: { kind: "aiChat", granted: true },
    });
    expect((await call("GET", "me", { token: user.token })).data).toMatchObject({
      aiConsent: true,
    });
  });

  it("does not expose a conversation to another user", async () => {
    const created = await call("POST", "chats", {
      token: alice,
      body: { message: "siyah spor ayakkabı", requestKey: crypto.randomUUID() },
    });
    expect(created.status).toBe(201);
    const id = (created.data as { id: string }).id;
    expect((await call("GET", `chats/${id}`, { token: alice })).status).toBe(200);
    expect((await call("GET", `chats/${id}`, { token: bob })).status).toBe(404);
    expect(
      (
        await call("POST", `chats/${id}/messages`, {
          token: bob,
          body: { request: { kind: "text", text: "selam" }, requestKey: crypto.randomUUID() },
        })
      ).status,
    ).toBe(404);
  });

  it("never treats the client capability header as authorization (decision 0390)", async () => {
    const client = "ios; 99.0.0; blocks=timeline,sources,admin";
    const created = await call("POST", "chats", {
      token: alice,
      body: { message: "mavi mont", requestKey: crypto.randomUUID() },
    });
    const id = (created.data as { id: string }).id;
    expect((await call("GET", `chats/${id}`, { client })).status).toBe(401);
    expect((await call("GET", `chats/${id}`, { token: bob, client })).status).toBe(404);
    const plain = await call("GET", `chats/${id}`, { token: alice });
    const claimed = await call("GET", `chats/${id}`, { token: alice, client });
    expect(claimed.data).toEqual(plain.data);
    expect(legacyViolations(plain.data)).toEqual([]);
  });

  it("keeps settings per user and really stores them (decision 0350)", async () => {
    const user = await newUser();
    const read = async (token = user.token) =>
      (await call("GET", "me/settings", { token })).data as MobileSettings;
    const consent = (kind: string, granted: unknown) =>
      call("POST", "me/consents", { token: user.token, body: { kind, granted } });

    expect((await read()).consents).toEqual({
      personalization: false,
      publicDiscovery: false,
      marketingEmail: false,
    });
    for (const kind of ["personalization", "publicDiscovery", "marketingEmail"]) {
      expect((await consent(kind, true)).status).toBe(200);
    }
    expect((await consent("cookie_analytics", true)).status).toBe(400);
    expect((await consent("__proto__", true)).status).toBe(400);
    expect((await consent("personalization", "yes")).status).toBe(400);
    expect((await consent("publicDiscovery", false)).status).toBe(200);
    expect((await read()).consents).toEqual({
      personalization: true,
      publicDiscovery: false,
      marketingEmail: true,
    });
    const { rows } = await owner.query(
      "SELECT kind, source FROM user_consent WHERE user_id = $1 AND kind = 'browsing_history'",
      [user.id],
    );
    expect(rows).toEqual([{ kind: "browsing_history", source: "account_settings" }]);

    const name = (displayName: unknown) =>
      call("PATCH", "me", { token: user.token, body: { displayName } });
    expect((await name("  Deniz \n Su ")).data).toEqual({ displayName: "Deniz Su" });
    expect((await name("   ")).status).toBe(400);
    expect((await call("GET", "me", { token: user.token })).data).toMatchObject({
      user: { displayName: "Deniz Su" },
    });

    const product = await owner.query(
      "SELECT id::int AS id, slug FROM product WHERE publication_state = 'published' LIMIT 1",
    );
    const productId = product.rows[0].id as number;
    const alert = await owner.query(
      "INSERT INTO alert (user_id, product_id, kind) VALUES ($1, $2, 'restock') RETURNING id::int AS id",
      [user.id, productId],
    );
    const alertId = alert.rows[0].id as number;
    expect((await read()).alerts).toMatchObject([{ id: alertId, detail: "Stoğa girince" }]);
    expect((await call("DELETE", `me/alerts/${alertId}`, { token: alice })).status).toBe(404);
    expect((await call("DELETE", `me/alerts/${alertId}`, { token: user.token })).status).toBe(200);
    expect((await read()).alerts).toEqual([]);

    // Bakılan ürün yalnız rıza açıkken yazılır ve silinebilir.
    const views = async () =>
      (await owner.query("SELECT 1 FROM product_view WHERE user_id = $1", [user.id])).rowCount;
    const open = () => call("GET", `products/${product.rows[0].slug}`, { token: user.token });
    expect((await open()).status).toBe(200);
    expect(await views()).toBe(1);
    expect((await call("DELETE", "me/history", { token: user.token })).status).toBe(200);
    expect(await views()).toBe(0);
    await consent("personalization", false);
    await open();
    expect(await views()).toBe(0);
    expect((await read()).interests).toEqual([]);
  });

  it("reports which of the asked products the caller saved (decision 0418)", async () => {
    const { rows } = await owner.query("SELECT id::int AS id FROM product ORDER BY id LIMIT 2");
    const [first, second] = rows.map((row) => row.id as number) as [number, number];
    await call("POST", "library", { token: alice, body: { productId: first } });
    const path = `library/ids?ids=${first},${second}`;
    expect((await call("GET", path, { token: alice })).data).toEqual({ ids: [first] });
    expect((await call("GET", path, { token: bob })).data).toEqual({ ids: [] });
    expect((await call("GET", path)).status).toBe(401);
    expect((await call("GET", "library/ids", { token: alice })).status).toBe(400);
    await call("DELETE", `library/${first}`, { token: alice });
    expect((await call("GET", path, { token: alice })).data).toEqual({ ids: [] });
  });

  it("opens a product whose slug carries an upper-case source id", async () => {
    const slug = `mobile-slug-HBC${randomBytes(6).toString("hex").toUpperCase()}`;
    await owner.query(
      `INSERT INTO product (slug, title, publication_state)
       VALUES ($1, 'Büyük harfli adres', 'published')`,
      [slug],
    );
    try {
      const { status, data } = await call("GET", `products/${slug}`);
      expect(status).toBe(200);
      expect(data).toMatchObject({ product: { slug }, webPath: `/urun/${slug}` });
      expect((await call("GET", `products/${slug.toLowerCase()}`)).status).toBe(404);
    } finally {
      await owner.query("DELETE FROM product WHERE slug = $1", [slug]);
    }
  });

  it("counts chat messages and deletes only the caller's chats", async () => {
    const [user, other] = [await newUser(), await newUser()];
    for (const { token } of [user, other]) {
      const body = { message: "kırmızı çanta", requestKey: crypto.randomUUID() };
      expect((await call("POST", "chats", { token, body })).status).toBe(201);
    }
    const settings = (await call("GET", "me/settings", { token: user.token }))
      .data as MobileSettings;
    expect(settings.usage?.map((row) => [row.window, row.used])).toEqual([
      ["hour", 1],
      ["day", 1],
      ["week", 1],
      ["month", 1],
    ]);
    expect((await call("DELETE", "chats", { token: user.token })).data).toEqual({ deleted: 1 });
    const left = async (token: string) =>
      ((await call("GET", "chats", { token })).data as { items: unknown[] }).items.length;
    expect(await left(user.token)).toBe(0);
    expect(await left(other.token)).toBe(1);
  });

  it("accepts a problem report from a signed-in user only", async () => {
    const user = await newUser();
    const body = { message: "Klavye mesaj alanını kapatıyor." };
    expect((await call("POST", "problems", { body })).status).toBe(401);
    expect((await call("POST", "problems", { token: user.token, body })).status).toBe(200);
    expect(
      (await call("POST", "problems", { token: user.token, body: { message: "kısa" } })).status,
    ).toBe(400);
    await owner.query("DELETE FROM feedback WHERE user_id = $1", [user.id]);
  });

  it("shows a finished research answer first, then the products it describes (decision 0348)", async () => {
    const user = await newUser();
    vi.stubEnv("CHAT_RESEARCH", "true");
    vi.stubEnv("CHAT_RESEARCH_USERS", String(user.id));
    const created = await call("POST", "chats", {
      token: user.token,
      body: { message: "Acme Court benzeri ayakkabılar", requestKey: crypto.randomUUID() },
    });
    const id = (created.data as { id: string }).id;
    const { rows } = await owner.query("SELECT id::int AS id FROM product ORDER BY id LIMIT 1");
    const intent = { query: "Acme Court", brand: null, category: null, colors: [] };
    await owner.query(
      `INSERT INTO chat_message (conversation_id, seq, role, kind, content, payload)
       VALUES ($1, 2, 'assistant', 'search', 'geçici', $2)`,
      [id, { intent }],
    );
    await owner.query(
      `INSERT INTO research_run (conversation_id, user_id, user_message_seq, assistant_seq,
                                 question, status, plan, finished_at, last_event_seq)
       VALUES ($1, $2, 1, 2, 'soru', 'failed', $3, now(), 1)`,
      [id, user.id, { products: { "Beta One": [rows[0].id] } }],
    );
    await owner.query(
      `INSERT INTO research_event (run_id, event_seq, kind, payload)
       SELECT id, 1, 'text', '{"text":"Beta One benzer bir taban kullanır."}'::jsonb
         FROM research_run WHERE conversation_id = $1`,
      [id],
    );
    const view = await call("GET", `chats/${id}`, { token: user.token });
    const last = (view.data as { messages: { blocks: { type: string; markdown?: string }[] }[] })
      .messages[1];
    expect(last?.blocks.map((b) => b.type)).toEqual(["text", "products"]);
    expect(last?.blocks[0]?.markdown).toContain("Beta One benzer bir taban kullanır.");
    expect(last?.blocks[0]?.markdown).not.toContain("geçici");
    // Karar 0390: başlıksız (yayınlanmış 1.0.0) istemci yalnız bildiği blokları alır.
    expect(legacyViolations(view.data)).toEqual([]);
  });

  it("exchanges a sign-in code once, only with the matching verifier", async () => {
    const { id } = await newUser();
    const verifier = randomBytes(32).toString("hex");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const { rows } = await owner.query("SELECT id FROM session WHERE user_id = $1", [id]);
    const sessionId = rows[0].id as string;
    const issue = () =>
      issueMobileAuthCode({ userId: id, sessionId, challenge, provider: "email" });
    const code = await issue();
    const first = await call("POST", "auth/exchange", { body: { code, verifier } });
    expect(first.status).toBe(200);
    const token = (first.data as { token: string }).token;
    expect((await call("GET", "me", { token })).status).toBe(200);
    expect((await call("POST", "auth/exchange", { body: { code, verifier } })).status).toBe(401);

    const other = await issue();
    const wrong = await call("POST", "auth/exchange", {
      body: { code: other, verifier: randomBytes(32).toString("hex") },
    });
    expect(wrong.status).toBe(401);

    await call("POST", "auth/sign-out", { token, body: {} });
    expect((await call("GET", "me", { token })).status).toBe(401);
  });

  it("returns a merchant address only after recording the click", async () => {
    const { rows } = await owner.query("SELECT id::int AS id FROM offer ORDER BY id LIMIT 1");
    const offerId = rows[0].id as number;
    const count = async () =>
      (await owner.query("SELECT count(*)::int AS n FROM click WHERE offer_id = $1", [offerId]))
        .rows[0].n as number;
    const before = await count();
    const bot = await call("POST", "exits", { body: { offerId }, agent: "okhttp/4.12.0" });
    expect(bot.status).toBe(400);
    expect(await count()).toBe(before);
    const exit = await call("POST", "exits", { body: { offerId, surface: "compare" } });
    expect(exit.status).toBe(200);
    expect((exit.data as { url: string }).url).toMatch(/^https?:\/\//);
    expect(await count()).toBe(before + 1);
  });

  it("deletes the account and ends the session", async () => {
    const { token } = await newUser();
    expect((await call("DELETE", "me", { token, body: {} })).status).toBe(200);
    expect((await call("GET", "me", { token })).status).toBe(401);
  });
});
