/**
 * Misafir erişimi: hesap sayfaları girişe yönlenir; mağaza şartı olan `/hesap-silme` (karar 0345)
 * ürün kapalıyken de girişsiz açık kalır.
 */
import { INITIAL_STATUS } from "@arilla/core/maintenance";
import { readSystemStatus } from "@arilla/core/maintenance-service";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { proxy } from "../proxy.ts";
import HesapSilmePage from "./hesap-silme/page.tsx";

vi.mock("@arilla/core/maintenance-service", () => ({ readSystemStatus: vi.fn() }));

beforeEach(() => {
  vi.stubEnv("ADMIN_HOST", "");
  vi.mocked(readSystemStatus).mockResolvedValue(INITIAL_STATUS);
});
afterEach(() => vi.unstubAllEnvs());

const visit = (path: string) => proxy(new NextRequest(`https://manicepte.com${path}`));

describe.each(["open", "closed"])("misafir erişimi (PRODUCT_ACCESS=%s)", (access) => {
  beforeEach(() => vi.stubEnv("PRODUCT_ACCESS", access));

  it("/hesap-silme yönlendirilmez", async () => {
    const response = await visit("/hesap-silme");
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it.each(["/hesap", "/hesap/gizlilik", "/hesap/veri-indir", "/gecmis"])(
    "%s girişe yönlenir",
    async (path) => {
      const response = await visit(path);
      // Ürün kapalıyken `/gecmis` landing'e de gidebilir; hiçbir durumda sayfa açılmaz.
      expect(response.status).toBe(307);
      const location = new URL(response.headers.get("location") as string);
      expect(["/giris", "/"]).toContain(location.pathname);
    },
  );
});

describe("/hesap-silme sayfası", () => {
  it("oturum istemeden çizilir ve siteye dönüş yolu verir", () => {
    const html = renderToStaticMarkup(createElement(HesapSilmePage));
    expect(html).toContain("Hesabını silme");
    expect(html).toContain('href="/"');
  });
});
