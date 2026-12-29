import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LoginGateModal } from "./login-gate-modal-client.tsx";

afterEach(() => vi.unstubAllGlobals());

function providerLinks(next?: string): string[] {
  const html = renderToStaticMarkup(
    createElement(LoginGateModal, { open: true, onClose: () => {}, next }),
  );
  return [...html.matchAll(/href="(\/giris\/(?:google|apple)[^"]*)"/g)].map(
    (match) => match[1] as string,
  );
}

describe("giris kapisinin ilk yuklemesi", () => {
  it("sunucu ile ilk tarayici render'inda ayni giris linklerini kullanir", () => {
    const serverLinks = providerLinks();
    vi.stubGlobal("window", {
      location: { pathname: "/ara", search: "?q=kulakl%C4%B1k" },
    });
    expect(providerLinks()).toEqual(serverLinks);
  });

  it("cagiranin verdigi donus yolunu sorgusuyla korur", () => {
    vi.stubGlobal("window", { location: { pathname: "/baska", search: "" } });
    const next = "/ara?q=kulakl%C4%B1k&sort=best_deal";
    expect(providerLinks(next)).toEqual([
      `/giris/google?next=${encodeURIComponent(next)}`,
      `/giris/apple?next=${encodeURIComponent(next)}`,
    ]);
  });
});

describe("giris modali icerigi (karar 0343)", () => {
  const html = renderToStaticMarkup(
    createElement(LoginGateModal, { open: true, onClose: () => {}, next: "/?q=kask&g=1" }),
  );

  it("e-posta secenegi donus yolunu tasir", () => {
    expect(html).toContain(
      `href="/giris/eposta?next=${encodeURIComponent("/?q=kask&g=1").replaceAll("&", "&amp;")}"`,
    );
    expect(html).toContain("E-posta ile devam et");
  });

  it("pazarlama kutusu isaretsiz gelir ve yasal baglantilar vardir", () => {
    expect(html).toContain('type="checkbox"');
    expect(html).not.toContain("checked=");
    expect(html).toContain('href="/kosullar"');
    expect(html).toContain('href="/gizlilik"');
  });
});
