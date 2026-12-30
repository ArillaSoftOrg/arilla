import { readSystemStatus } from "@arilla/core/maintenance-service";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy.ts";

vi.mock("@arilla/core/maintenance-service", () => ({ readSystemStatus: vi.fn() }));

/**
 * #717: yönetim ana makinesi kararı `not_found` iken `proxy.ts` gövdesiz 404 dönüyordu.
 * Sayfa yolları artık görünür 404 belgesi alır; makine okuyan `/api/*` uçları gövdesiz kalır.
 */
beforeEach(() => {
  vi.mocked(readSystemStatus).mockResolvedValue(null);
  vi.stubEnv("PRODUCT_ACCESS", "open");
  // Geçersiz ADMIN_HOST: yönetim alanı hiçbir ana makinede açılmaz (fail-closed).
  vi.stubEnv("ADMIN_HOST", "not a host!!");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("proxy 404 (yönetim ana makinesi)", () => {
  it("yönetim sayfa yolu: 404 + görünür belge + noindex, önbelleksiz", async () => {
    const res = await proxy(new NextRequest("https://manicepte.com/yonetim/kullanicilar"));
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = await res.text();
    expect(body).toContain("Burada aradığın sayfayı bulamadık.");
    expect(body).toContain('href="/"');
  });

  it("HEAD gövdesiz, durum kodu aynı", async () => {
    const res = await proxy(new NextRequest("https://manicepte.com/yonetim", { method: "HEAD" }));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
  });

  it("yönetim API ucu makine okur: gövdesiz 404", async () => {
    const res = await proxy(new NextRequest("https://manicepte.com/api/yonetim/x"));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
  });

  it("public yollar etkilenmez", async () => {
    const res = await proxy(new NextRequest("https://manicepte.com/trendler"));
    expect(res.status).toBe(200);
  });
});
