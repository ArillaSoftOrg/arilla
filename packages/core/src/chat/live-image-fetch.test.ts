/**
 * `fetchLiveChatImage` GERÇEK `safeGet` ile (yalnız `node:https` sahte): gstatic engel listesi atlaması, yönlendirme kısıtı,
 * eksik gövde, imza denetimi ve boyut sınırı. Gerçek ağa istek ATILMAZ.
 */
import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requested: string[] = [];
let script: (url: string) => {
  status: number;
  headers?: Record<string, string>;
  body?: Buffer;
};

vi.mock("node:https", () => ({
  request: (url: URL, _o: unknown, onResponse: (res: EventEmitter) => void) => {
    const req = new EventEmitter() as EventEmitter & {
      end: () => void;
      destroy: (e?: Error) => void;
    };
    req.destroy = (error) => {
      if (error) queueMicrotask(() => req.emit("error", error));
    };
    req.end = () => {
      requested.push(url.toString());
      const out = script(url.toString());
      const res = new EventEmitter() as EventEmitter & {
        statusCode: number;
        headers: Record<string, string>;
        destroy: () => void;
      };
      res.statusCode = out.status;
      res.headers = out.headers ?? {};
      res.destroy = () => queueMicrotask(() => res.emit("close"));
      queueMicrotask(() => {
        onResponse(res);
        queueMicrotask(() => {
          if (out.body && out.status < 300) res.emit("data", out.body);
          res.emit("close");
        });
      });
    };
    return req;
  },
}));

const { fetchLiveChatImage } = await import("./live-chat.ts");
const { memoryLiveStore } = await import("./live-test-store.ts");

const CONV = "11111111-1111-4111-8111-111111111111";
const REF = "lr_0123456789abcdef0123";
const THUMB = "https://encrypted-tbn0.gstatic.com/shopping?q=tbn:AbCdEf&s=1";
const ENV = {
  LIVE_SHOPPING_ENABLED: "true",
  SERPAPI_API_KEY: "SENTETIKANAHTAR0123456789abcdef",
  LIVE_SHOPPING_LEGAL_APPROVED: "true",
  CHAT_LIVE_SEARCH: "on",
  CHAT_LIVE_USERS: "7",
  CHAT_LIVE_IMAGES: "on",
};
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);

function seeded(imageUrl = THUMB) {
  const mem = memoryLiveStore();
  void mem.put(
    `chatlive:${CONV}:${REF}:p`,
    JSON.stringify({
      productId: "p",
      provider: "serpapi_google_shopping",
      exp: Date.now() + 1e6,
      card: {},
      offers: [],
      imageUrl,
    }),
    600,
  );
  return mem;
}
const run = (store: ReturnType<typeof seeded>, env: Record<string, string> = ENV) =>
  fetchLiveChatImage({ userId: 7, conversationId: CONV, ref: REF }, { env, store });
const ok = (body: Buffer, extra: Record<string, string> = {}) => ({
  status: 200,
  headers: { "content-type": "image/jpeg", "content-length": String(body.length), ...extra },
  body,
});

beforeEach(() => {
  requested.length = 0;
});

describe("fetchLiveChatImage (gerçek safeGet)", () => {
  it("gstatic küçük görseli çekilir ve adres sorgusuyla AYNEN istenir", async () => {
    script = () => ok(JPEG);
    const out = await run(seeded());
    expect(out.status).toBe("ok");
    expect(requested).toEqual([THUMB]);
  });

  it("gstatic içinde yönlendirme izlenir; başka ana makineye yönlendirme reddedilir ve o adrese istek atılmaz", async () => {
    script = (url) =>
      url.includes("tbn0")
        ? { status: 302, headers: { location: "https://encrypted-tbn1.gstatic.com/x" } }
        : ok(JPEG);
    expect((await run(seeded())).status).toBe("ok");
    requested.length = 0;
    script = () => ({ status: 302, headers: { location: "https://magaza.example.com/x.jpg" } });
    expect((await run(seeded())).status).toBe("unavailable");
    expect(requested).toEqual([THUMB]);
  });

  it("eksik gövde (bildirilen uzunluk ≠ gelen) iletilmez", async () => {
    script = () => ok(JPEG, { "content-length": String(JPEG.length + 100) });
    expect((await run(seeded())).status).toBe("unavailable");
  });

  it("içerik türü yalan söylese bile imza denetimi: SVG/HTML 'image/jpeg' diye geçemez", async () => {
    script = () =>
      ok(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>"));
    expect((await run(seeded())).status).toBe("unavailable");
  });

  it("boyut sınırı: 400 KB ve üstü reddedilir (gövde kesilir, eksik sayılır)", async () => {
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(600_000, 2)]);
    script = () => ok(big);
    expect((await run(seeded())).status).toBe("unavailable");
  });

  it("404/500 ve türsüz yanıt reddedilir", async () => {
    script = () => ({ status: 404, headers: {} });
    expect((await run(seeded())).status).toBe("unavailable");
    script = () => ({ status: 200, headers: { "content-type": "text/html" }, body: JPEG });
    expect((await run(seeded())).status).toBe("unavailable");
  });

  it("oturum kaydındaki gstatic dışı adrese hiç istek atılmaz", async () => {
    script = () => ok(JPEG);
    expect((await run(seeded("https://magaza.example.com/a.jpg"))).status).toBe("not_found");
    expect(requested).toEqual([]);
  });
});
