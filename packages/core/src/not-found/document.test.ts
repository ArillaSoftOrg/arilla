import { describe, expect, it } from "vitest";
import { NOT_FOUND_COPY } from "./copy.ts";
import { NOT_FOUND_HEADERS, notFoundDocument, notFoundResponse } from "./document.ts";

describe("notFoundDocument (#717)", () => {
  const html = notFoundDocument();

  it("boş değil; başlık, açıklama ve ana sayfa bağlantısı var", () => {
    expect(html.length).toBeGreaterThan(500);
    expect(html).toContain(NOT_FOUND_COPY.title);
    expect(html).toContain(NOT_FOUND_COPY.body.replaceAll("'", "&#39;"));
    expect(html).toContain('<a class="primary" href="/">Aramaya dön</a>');
    expect(html).toContain('<h1 id="not-found-title">');
  });

  it("açık ve koyu tema: sistem renkleri, koda gömülü renk yok", () => {
    expect(html).toContain("color-scheme:light dark");
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(html).not.toMatch(/\b(?:rgb|hsl)a?\(/);
  });

  it("320 px için tek sütun kuralı ve 44 px dokunma hedefi", () => {
    expect(html).toContain('name="viewport" content="width=device-width,initial-scale=1"');
    expect(html).toContain("min-height:44px");
    expect(html).toContain("@media(max-width:480px)");
  });

  it("eski marka ifadesi yok; üçüncü taraf kaynak yok", () => {
    expect(html).not.toMatch(/arilla/i);
    expect(html).not.toMatch(/(?:src|href)="https?:/i);
    expect(html).not.toContain("<script");
  });

  it("bağlantılar kaçışlanır", () => {
    const out = notFoundDocument({ links: [{ href: '/x"><b>', label: "<i>a</i>" }] });
    expect(out).not.toContain("<b>");
    expect(out).toContain("&lt;i&gt;a&lt;/i&gt;");
  });

  it("yanıt: gerçek 404, HEAD gövdesiz, dizine girmez ve önbelleğe alınmaz", async () => {
    const res = notFoundResponse("GET");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toBe(NOT_FOUND_HEADERS["content-type"]);
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect((await res.text()).length).toBeGreaterThan(500);
    const head = notFoundResponse("HEAD");
    expect(head.status).toBe(404);
    expect(await head.text()).toBe("");
  });
});
