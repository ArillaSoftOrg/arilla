/**
 * Karar 0370, güvenlik sınırı: (1) Google / Apple / telefon hesabı 1 saatten eski oturumla hiçbir
 * yoldan "taze" sayılamaz, mobil giriş devri dahil; (2) iptal edilen çerez ve token ile web ve mobil
 * uçlara erişilemez. Gerçek yerel Postgres + Redis; sağlayıcılar çağrılmaz.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  generateRawToken,
  hashToken,
  listOwnSessions,
  renewSessionExpiry,
  verifySessionToken,
} from "@arilla/core";
import { createDatabase, getDatabase } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ token: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "session" && state.token ? { name, value: state.token } : undefined,
    delete: () => {},
  }),
  headers: async () => new Headers(),
}));

class RedirectSignal extends Error {
  constructor(readonly to: string) {
    super(`redirect:${to}`);
  }
}

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new RedirectSignal(to);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

function assertLocal(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} tanımlı değil`);
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(value).hostname)) {
    throw new Error(`${name} yerel değil; bu test yalnızca yerelde çalışır.`);
  }
  return value;
}

const owner = createDatabase(assertLocal("DATABASE_URL_OWNER")).$client;
const users: number[] = [];
const AGENT = "ManiCepte/1.0.0 (android 36) Mobile";

async function createUser(identity?: "google" | "apple" | "phone", role = "user") {
  const email = `sec-${randomBytes(6).toString("hex")}@example.test`;
  const { rows } = await owner.query(
    "INSERT INTO app_user (email, role) VALUES ($1, $2) RETURNING id::int AS id",
    [email, role],
  );
  const id = rows[0].id as number;
  users.push(id);
  if (identity) {
    await owner.query(
      "INSERT INTO user_identity (user_id, provider, provider_subject) VALUES ($1, $2, $3)",
      [id, identity, `sub-${email}`],
    );
  }
  return id;
}

async function addSession(userId: number, ageHours = 0): Promise<string> {
  const raw = generateRawToken();
  await owner.query(
    `INSERT INTO session (user_id, token_hash, created_at, expires_at)
     VALUES ($1, $2, now() - make_interval(hours => $3), now() + interval '30 days')`,
    [userId, hashToken(raw), ageHours],
  );
  return raw;
}

const sessionCount = async (userId: number) =>
  (await owner.query("SELECT count(*)::int AS n FROM session WHERE user_id = $1", [userId])).rows[0]
    .n as number;

async function mobileApi(method: "GET" | "POST", path: string, token?: string, body?: unknown) {
  const route = await import("../../api/mobile/v1/[...path]/route.ts");
  const headers: Record<string, string> = { "user-agent": AGENT };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await route[method](
    new Request(`http://localhost/api/mobile/v1/${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    { params: Promise.resolve({ path: path.split("/") }) },
  );
  return { status: response.status, data: await response.json().catch(() => null) };
}

/** Gerçek devir: web çereziyle onay POST'u, sonra uygulamanın kodu oturuma çevirmesi. */
async function handoff(webToken: string) {
  const { POST } = await import("../../mobil/giris/tamam/route.ts");
  const verifier = randomBytes(32).toString("hex");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  state.token = webToken;
  const response = await POST(
    new Request("http://localhost/mobil/giris/tamam", {
      method: "POST",
      headers: { origin: "http://localhost", host: "localhost" },
      body: new URLSearchParams({ challenge, state: "s".repeat(24), p: "google" }),
    }),
  );
  const code = /code=([A-Za-z0-9_-]+)/.exec(await response.text())?.[1];
  const exchange = () => mobileApi("POST", "auth/exchange", undefined, { code, verifier });
  return { status: response.status, code, exchange };
}

beforeAll(() => {
  assertLocal("DATABASE_URL");
  assertLocal("REDIS_URL");
  vi.stubEnv("MOBILE_API_ENABLED", "true");
  vi.stubEnv("APP_URL", "http://localhost");
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await owner.query("DELETE FROM admin_audit_event WHERE actor_user_id = ANY($1)", [users]);
  await owner.query("DELETE FROM app_user WHERE id = ANY($1)", [users]);
  await owner.end();
});

async function attempts(): Promise<unknown[]> {
  const { logoutAllDevicesAction } = await import("../actions.ts");
  const { revokeOtherSessionsAction, revokeSessionAction } = await import("./actions.ts");
  // Şifre uyduran tek deneme (ortak sınır 15 dakikada 5); diğerleri şifresiz.
  return [
    await logoutAllDevicesAction("herhangi-bir-sifre-42"),
    await logoutAllDevicesAction(),
    await revokeOtherSessionsAction(),
    await revokeOtherSessionsAction(""),
    await revokeSessionAction("x"),
  ];
}

describe.each(["google", "apple", "phone"] as const)("%s hesabı: yeniden doğrulama", (provider) => {
  it("eski oturumla şifre uydurarak da, mobil devirle de atlatılamaz", async () => {
    const me = await createUser(provider);
    const stale = await addSession(me, 3);
    await addSession(me, 3);
    state.token = stale;
    for (const result of await attempts()) expect(result).toEqual({ status: "reauth" });

    // Devir yeni bir oturum açar ama kimlik doğrulama anı yenilenmez.
    const { exchange } = await handoff(stale);
    const exchanged = await exchange();
    expect(exchanged.status).toBe(200);
    const minted = (exchanged.data as { token: string }).token;
    const source = await verifySessionToken(getDatabase(), stale);
    expect((await verifySessionToken(getDatabase(), minted))?.sessionCreatedAt).toEqual(
      source?.sessionCreatedAt,
    );
    state.token = minted;
    for (const result of await attempts()) expect(result).toEqual({ status: "reauth" });

    // Zincirleme devir de yenilemez.
    const second = await (await handoff(minted)).exchange();
    state.token = (second.data as { token: string }).token;
    for (const result of await attempts()) expect(result).toEqual({ status: "reauth" });
    expect(await sessionCount(me)).toBe(4);
  });
});

describe("yönetim taze girişi", () => {
  it("mobil devirle yenilenemez", async () => {
    const admin = await createUser("google", "admin");
    const stale = await addSession(admin, 3);
    const exchanged = await (await handoff(stale)).exchange();
    const user = await verifySessionToken(
      getDatabase(),
      (exchanged.data as { token: string }).token,
    );
    expect(Date.now() - (user?.sessionCreatedAt?.getTime() ?? 0)).toBeGreaterThan(2.9 * 3600_000);
  });
});

describe("yeniden giriş sonrası liste", () => {
  it("yalnız şimdiki oturum 'bu cihaz'; aynı tarayıcının eski oturumu işaretlenmez", async () => {
    const me = await createUser("apple");
    const old = await addSession(me, 3);
    const fresh = await addSession(me);
    const user = await verifySessionToken(getDatabase(), fresh);
    if (!user) throw new Error("oturum yok");
    const list = await listOwnSessions(getDatabase(), user);
    expect(list.filter((row) => row.current)).toHaveLength(1);
    expect(list[0]?.signedInAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(list[1]?.current).toBe(false);
    expect((await verifySessionToken(getDatabase(), old))?.id).toBe(me);
  });
});

describe("iptal sonrası eski çerez ve token", () => {
  it("web eylemleri, mobil uçlar, yenileme ve bekleyen devir kodu reddedilir", async () => {
    const me = await createUser("google");
    const current = await addSession(me);
    const victim = await addSession(me);
    const mobile = ((await (await handoff(victim)).exchange()).data as { token: string }).token;
    const pending = await handoff(victim);
    expect((await mobileApi("GET", "me", mobile)).status).toBe(200);
    expect((await mobileApi("GET", "me", victim)).status).toBe(200);

    const { revokeOtherSessionsAction } = await import("./actions.ts");
    state.token = current;
    expect(await revokeOtherSessionsAction()).toEqual({ status: "revoked", count: 2 });

    for (const token of [victim, mobile]) {
      expect(await verifySessionToken(getDatabase(), token)).toBeNull();
      expect(await renewSessionExpiry(getDatabase(), token)).toBeNull();
      expect((await mobileApi("GET", "me", token)).status).toBe(401);
      state.token = token;
      await expect(revokeOtherSessionsAction()).rejects.toThrow("redirect:/giris");
    }
    // İptalden ÖNCE üretilmiş kod yeni oturum açamaz; iptal edilen çerez yeni kod da üretemez.
    expect((await pending.exchange()).status).toBe(401);
    expect((await handoff(victim)).status).toBe(401);
    expect(await sessionCount(me)).toBe(1);
    expect((await verifySessionToken(getDatabase(), current))?.id).toBe(me);
  });
});
