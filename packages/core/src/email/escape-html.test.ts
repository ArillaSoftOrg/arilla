import { describe, expect, it } from "vitest";
import { buildAlertEmail } from "../account/send-alert-email.ts";
import { buildLoginEmail } from "../auth/send-login-email.ts";
import { escapeHtml } from "./escape-html.ts";

describe("escapeHtml", () => {
  it("escapes all HTML-significant characters", () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
  });

  it("leaves plain Turkish text untouched", () => {
    expect(escapeHtml("Işıklı çanta İstanbul ğüşöç")).toBe("Işıklı çanta İstanbul ğüşöç");
  });
});

describe("email bodies", () => {
  it("escapes product title and size in alert HTML", () => {
    const mail = buildAlertEmail({
      kind: "size_restock",
      productTitle: `<img src=x onerror="alert(1)">`,
      productUrl: "https://arilla.example/urun/a?b=1&c=2",
      sizeNorm: "<b>M</b>",
    });
    expect(mail.html).not.toContain("<img");
    expect(mail.html).not.toContain("<b>");
    expect(mail.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(mail.html).toContain('href="https://arilla.example/urun/a?b=1&amp;c=2"');
    // Duz metin govde HTML degil; ham kalir.
    expect(mail.text).toContain(`<img src=x onerror="alert(1)">`);
  });

  it("escapes the login URL in HTML", () => {
    const mail = buildLoginEmail(`https://arilla.example/giris/dogrula?token=a"b`);
    expect(mail.html).toContain('href="https://arilla.example/giris/dogrula?token=a&quot;b"');
    expect(mail.subject).toBe("Giriş bağlantın");
    expect(mail.text).toContain("15 dakika");
  });

  it("login e-postası gerçek token süresini yazar", () => {
    expect(buildLoginEmail("https://arilla.example/x", 30).text).toContain("30 dakika");
    expect(buildLoginEmail("https://arilla.example/x", Number.NaN).text).toContain("15 dakika");
  });

  it("alarm e-postası yasaklı kelime taşımaz, uzun ürün adını konuda kısaltır", () => {
    const title = "Çok uzun ürün adı ".repeat(10).trim();
    const mail = buildAlertEmail(
      { kind: "price_drop", productTitle: title, productUrl: "https://arilla.example/urun/a" },
      "https://arilla.example/alarmlar",
    );
    expect(mail.subject.endsWith("… fiyatı düştü")).toBe(true);
    expect(mail.subject.length).toBeLessThan(80);
    expect(mail.text).toContain(title);
    expect(mail.text).toContain("https://arilla.example/alarmlar");
    for (const banned of ["ucuz", "satın al", "dupe"]) {
      expect(mail.html.toLocaleLowerCase("tr-TR")).not.toContain(banned);
      expect(mail.subject.toLocaleLowerCase("tr-TR")).not.toContain(banned);
    }
  });

  it("beden stok alarmı bedeni gösterir", () => {
    const mail = buildAlertEmail({
      kind: "size_restock",
      productTitle: "Tişört",
      productUrl: "https://arilla.example/urun/t",
      sizeNorm: "M",
    });
    expect(mail.subject).toBe("Tişört yeniden stokta");
    expect(mail.text).toContain("Beden: M");
  });
});
