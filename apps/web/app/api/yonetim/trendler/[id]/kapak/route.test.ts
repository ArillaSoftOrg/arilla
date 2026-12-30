import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: null as null | {
    id: number;
    role: string;
    sessionCreatedAt: Date;
    sessionAdminActiveAt: Date;
  },
  upload: vi.fn(),
}));

vi.mock("../../../../../lib/session-cookie.ts", () => ({ readSessionCookie: async () => "tok" }));
vi.mock("@arilla/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@arilla/db")>()),
  getDatabase: () => ({}),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../../../../../lib/cover-storage.ts", () => ({ getCoverStorage: () => ({}) }));
vi.mock("@arilla/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@arilla/core")>()),
  verifySessionToken: async () => state.user,
  uploadTrendCover: (...args: unknown[]) => state.upload(...args),
}));

import { POST } from "./route.ts";

const ctx = { params: Promise.resolve({ id: "7" }) };
const HOST = "yonetim.test";

function multipart(extra: Record<string, string> = {}, bytes = 100) {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(bytes)], "k.jpg", { type: "image/jpeg" }));
  form.set("kind", "original");
  form.set("reason", "Kapak yükleme testi");
  for (const [k, v] of Object.entries(extra)) form.set(k, v);
  return form;
}
async function req(form: FormData | string, headers: Record<string, string> = {}) {
  // Gövde önceden serileştirilir (canlı FormData akışı iptalde undici'de yapay hata üretir).
  let body: BodyInit = form as string;
  const extra: Record<string, string> = {};
  if (form instanceof FormData) {
    const serialized = new Response(form);
    extra["content-type"] = serialized.headers.get("content-type") ?? "";
    body = new Uint8Array(await serialized.arrayBuffer());
  }
  return new Request(`https://${HOST}/api/yonetim/trendler/7/kapak`, {
    method: "POST",
    body,
    headers: { host: HOST, origin: `https://${HOST}`, ...extra, ...headers },
  });
}
const freshAdmin = () => ({
  id: 1,
  role: "admin",
  sessionCreatedAt: new Date(),
  sessionAdminActiveAt: new Date(),
});

beforeEach(() => {
  vi.stubEnv("TREND_COVER_UPLOAD", "on");
  vi.stubEnv("ADMIN_HOST", "");
  state.user = freshAdmin();
  state.upload.mockReset();
});

describe("POST /api/yonetim/trendler/[id]/kapak", () => {
  it("bayrak kapalıyken 404 ve hiçbir şey çağrılmaz", async () => {
    vi.stubEnv("TREND_COVER_UPLOAD", "");
    expect((await POST(await req(multipart()), ctx)).status).toBe(404);
    expect(state.upload).not.toHaveBeenCalled();
  });
  it("farklı kökenli istek 404", async () => {
    const r = await POST(await req(multipart(), { origin: "https://evil.test" }), ctx);
    expect(r.status).toBe(404);
    expect(state.upload).not.toHaveBeenCalled();
  });
  it("oturum yok ya da yetkisiz rol 404", async () => {
    state.user = null;
    expect((await POST(await req(multipart()), ctx)).status).toBe(404);
    state.user = { ...freshAdmin(), role: "user" };
    expect((await POST(await req(multipart()), ctx)).status).toBe(404);
    expect(state.upload).not.toHaveBeenCalled();
  });
  it("rutin içerik işlemi: 1 saatten eski giriş reddedilmez (karar 0361)", async () => {
    state.user = { ...freshAdmin(), sessionCreatedAt: new Date(Date.now() - 2 * 3_600_000) };
    state.upload.mockResolvedValue({ status: "not_found" });
    const r = await POST(await req(multipart()), ctx);
    expect(r.status).not.toBe(403);
    expect(state.upload).toHaveBeenCalledOnce();
  });
  it("yönetim hareketsizliği ya da azami süre dolmuşsa 401", async () => {
    for (const [ageHours, idleHours] of [
      [48, 25],
      [8 * 24, 0],
    ] as const) {
      state.user = {
        ...freshAdmin(),
        sessionCreatedAt: new Date(Date.now() - ageHours * 3_600_000),
        sessionAdminActiveAt: new Date(Date.now() - idleHours * 3_600_000),
      };
      const r = await POST(await req(multipart()), ctx);
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "session_expired" });
    }
    expect(state.upload).not.toHaveBeenCalled();
  });
  it("multipart olmayan istek 400; aşırı büyük gövde 413 (core çağrılmaz)", async () => {
    expect((await POST(await req("x", { "content-type": "text/plain" }), ctx)).status).toBe(400);
    const big = await POST(await req(multipart({}, 5_200_000)), ctx);
    expect(big.status).toBe(413);
    expect(state.upload).not.toHaveBeenCalled();
  });
  it("başarılı istekte alanlar core'a eşlenir", async () => {
    state.upload.mockResolvedValue({
      status: "uploaded",
      key: "trends/t7/a.webp",
      url: "https://m/x",
    });
    const r = await POST(
      await req(
        multipart({
          kind: "licensed",
          note: "Stok",
          licenseRef: "L1",
          focalX: "0.3",
          focalY: "0.6",
          expectedHeroImageUrl: "https://a/b.jpg",
        }),
      ),
      ctx,
    );
    expect(r.status).toBe(200);
    const input = state.upload.mock.calls[0]?.[3];
    expect(input).toMatchObject({
      trendId: "7",
      expected: { heroImageUrl: "https://a/b.jpg", heroMediaKey: null },
      provenance: { kind: "licensed", note: "Stok", licenseRef: "L1" },
      focalX: "0.3",
      focalY: "0.6",
    });
    expect(Buffer.isBuffer(input.file)).toBe(true);
  });
  it.each([
    [{ status: "conflict" }, 409],
    [{ status: "not_found" }, 404],
    [{ status: "rate_limited" }, 429],
    [{ status: "disabled" }, 404],
  ])("core sonucu %j → %i", async (result, code) => {
    state.upload.mockResolvedValue(result);
    expect((await POST(await req(multipart()), ctx)).status).toBe(code);
  });
  it("doğrulama hatası 422 ileti taşır; beklenmeyen hata 500 ve ayrıntı sızdırmaz", async () => {
    const { TrendValidationError } = await import("@arilla/core");
    state.upload.mockRejectedValueOnce(new TrendValidationError("Kaynak türü zorunlu."));
    const a = await POST(await req(multipart()), ctx);
    expect(a.status).toBe(422);
    expect(await a.json()).toEqual({ error: "invalid", message: "Kaynak türü zorunlu." });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.upload.mockRejectedValueOnce(new Error("secret-connection-string"));
    const b = await POST(await req(multipart()), ctx);
    expect(b.status).toBe(500);
    expect(JSON.stringify(await b.json())).not.toContain("secret");
  });
});
