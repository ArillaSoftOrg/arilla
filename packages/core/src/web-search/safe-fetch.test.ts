/**
 * `safeGet` yönlendirme kısıtı (`onlyHost`) ve toplam süre sınırı. Ağ yok: `node:https` sahtelenir.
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
  request: (url: URL, _options: unknown, onResponse: (res: EventEmitter) => void) => {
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

const { safeGet } = await import("./safe-fetch.ts");
const GSTATIC = /^encrypted-tbn\d\.gstatic\.com$/;
const opts = { maxBytes: 1000, timeoutMs: 1000, accept: "image/png" };

beforeEach(() => {
  requested.length = 0;
});

describe("safeGet onlyHost", () => {
  it("yönlendirme izin verilen ana makineye giderse izlenir", async () => {
    const redirect: Record<string, string> = { location: "https://encrypted-tbn1.gstatic.com/b" };
    const image: Record<string, string> = { "content-type": "image/png" };
    script = (url) =>
      url.includes("tbn0")
        ? { status: 302, headers: redirect }
        : { status: 200, headers: image, body: Buffer.from("x") };
    const reasons: string[] = [];
    const res = await safeGet("https://encrypted-tbn0.gstatic.com/a", {
      ...opts,
      onlyHost: GSTATIC,
      report: (r) => reasons.push(r),
    });
    expect(res?.status).toBe(200);
    expect(requested).toHaveLength(2);
  });

  it("başka ana makineye (genel olsa bile) yönlendirme REDDEDİLİR ve o adrese istek atılmaz", async () => {
    script = () => ({ status: 302, headers: { location: "https://magaza.example.com/x.png" } });
    const reasons: string[] = [];
    const res = await safeGet("https://encrypted-tbn0.gstatic.com/a", {
      ...opts,
      onlyHost: GSTATIC,
      report: (r) => reasons.push(r),
    });
    expect(res).toBeNull();
    expect(requested).toEqual(["https://encrypted-tbn0.gstatic.com/a"]);
    expect(reasons).toContain("bad_redirect");
  });

  it("http, IP ve gstatic'e benzeyen sahte ana makineye yönlendirme reddedilir", async () => {
    for (const location of [
      "http://encrypted-tbn1.gstatic.com/a",
      "https://169.254.169.254/latest",
      "https://encrypted-tbn1.gstatic.com.evil.example/a",
      "https://evil-encrypted-tbn1.gstatic.com/a",
    ]) {
      requested.length = 0;
      script = () => ({ status: 302, headers: { location } });
      const res = await safeGet("https://encrypted-tbn0.gstatic.com/a", {
        ...opts,
        onlyHost: GSTATIC,
      });
      expect(res).toBeNull();
      expect(requested).toHaveLength(1);
    }
  });

  it("onlyHost: sorgu parametreleri sırası ve içeriğiyle AYNEN gider (kanonikleştirme yok)", async () => {
    script = () => ({
      status: 200,
      headers: { "content-type": "image/png" },
      body: Buffer.from("x"),
    });
    await safeGet("https://encrypted-tbn0.gstatic.com/shopping?q=tbn:AbC&s=1&usqp=CAE", {
      ...opts,
      onlyHost: GSTATIC,
    });
    expect(requested[0]).toBe("https://encrypted-tbn0.gstatic.com/shopping?q=tbn:AbC&s=1&usqp=CAE");
  });

  it("onlyHost: IP, kimlik bilgisi, http, özel port ve desen dışı ana makine İLK ADRESTE de reddedilir", async () => {
    script = () => ({ status: 200, headers: {}, body: Buffer.from("x") });
    for (const url of [
      "https://evil.example.com/a.png",
      "http://encrypted-tbn0.gstatic.com/a.png",
      "https://user:pw@encrypted-tbn0.gstatic.com/a.png",
      "https://encrypted-tbn0.gstatic.com:8443/a.png",
      "https://169.254.169.254/a.png",
    ]) {
      expect(await safeGet(url, { ...opts, onlyHost: GSTATIC })).toBeNull();
    }
    expect(requested).toEqual([]);
  });

  it("onlyHost yokken gstatic genel engel listesinde kalır (mevcut çağıranlar değişmez)", async () => {
    script = () => ({ status: 200, headers: {}, body: Buffer.from("x") });
    expect(await safeGet("https://encrypted-tbn0.gstatic.com/a", opts)).toBeNull();
    expect(requested).toEqual([]);
  });
});
