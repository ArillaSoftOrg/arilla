import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatMarkdown } from "./chat-markdown.tsx";

const render = (text: string) => renderToStaticMarkup(createElement(ChatMarkdown, { text }));

const TABLE = [
  "### Karşılaştırma",
  "",
  "| Ürün | Fiyat | Mağaza | Not |",
  "|---|---|---|---|",
  "| **Model A** | 849 TL | Trendyol | belirtilmemiş |",
].join("\n");

describe("ChatMarkdown (karar 0274)", () => {
  it("plain old messages stay plain paragraphs and keep their line breaks", () => {
    expect(render("Tamam, bakalım.")).toContain("<p>Tamam, bakalım.</p>");
    expect(render("Birinci satır\nikinci satır")).toContain("Birinci satır\nikinci satır");
  });

  it("renders headings, emphasis, lists, rules and a scrollable table", () => {
    const html = render(`# Başlık\n\n**kalın** ve *italik*\n\n- bir\n\n1. iki\n\n---\n\n${TABLE}`);
    for (const tag of ["<h3>", "<strong>", "<em>", "<ul>", "<ol>", "<hr/>", "<table>", "<th>"]) {
      expect(html).toContain(tag);
    }
    expect(html).toContain('<section class="');
    expect(html).toContain('tabindex="0"');
    expect(html).not.toContain("<h1");
  });

  it("never emits raw HTML, scripts, images or unsafe links", () => {
    const html = render(
      [
        '<script>alert(1)</script><img src=x onerror="alert(1)">',
        "[a](javascript:alert(1)) [b](data:text/html,x) [c](//evil.example)",
        "![izleme](https://evil.example/p.png)",
        "[mağaza](https://shop.example/urun) www.shop.example <https://shop.example>",
      ].join("\n\n"),
    );
    for (const bad of ["<script", "<img", "onerror", "javascript:", "<a ", "href="]) {
      expect(html).not.toContain(bad);
    }
  });

  it("keeps internal links clickable", () => {
    expect(render("[ürün](/urun/x) [kaynak](#kaynak-1)")).toMatch(
      /href="\/urun\/x".*href="#kaynak-1"/,
    );
  });

  it("every prefix of a rich answer renders without throwing or leaking markup", () => {
    const full = `Giriş **kalın** [bağlantı](/urun/x) <b>ham</b>\n\n${TABLE}`;
    for (let i = 1; i <= full.length; i++) {
      expect(render(full.slice(0, i))).not.toContain("<b>");
    }
  });
});
