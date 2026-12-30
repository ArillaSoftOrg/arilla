import type { ResearchRunView } from "@arilla/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  catalogLookups,
  comparisonRows,
  paragraphs,
  purchaseNotes,
  ReportText,
  ResearchSources,
  sourceEntries,
} from "./research-report.tsx";

type Report = NonNullable<ResearchRunView["report"]>;
const sentence = (text: string, claimIds = ["c1"], inference = false) => ({
  text,
  claimIds,
  inference,
});
const source = (id: string, url: string) => ({
  id,
  url,
  title: "Teknik özellikler",
  snippet: "",
  date: null,
  domain: "www.dyson.com.tr",
  tier: "manufacturer" as const,
});
const report: Report = {
  title: "Süpürge seçimi",
  verdict: [sentence("**V8 Absolute** daha uzun çalışır.", ["c1"], true)],
  sections: [
    { title: "Farklar", sentences: [sentence("Hazne 0,54 L.")] },
    { title: "Eksiler", sub: true, list: true, sentences: [sentence("Ağır."), sentence("Sesli.")] },
  ],
  unknowns: ["Filtre sınıfı doğrulanamadı."],
  table: [],
  sources: [
    source("s1", "https://www.dyson.com.tr/v8"),
    source("s2", "https://www.dyson.com.tr/v8/?ref=1"),
  ],
};
const claims = [
  { id: "c1", sourceId: "s2", entity: "Dyson V8", attribute: "pil ömrü" },
  { id: "c2", sourceId: "s1", entity: "Dyson V8", attribute: "renk" },
] as ResearchRunView["claims"];

const html = (value: Report) => renderToStaticMarkup(createElement(ReportText, { report: value }));

describe("araştırma görünümü (karar 0277)", () => {
  it("numara, yıldız ve bilinmeyenler listesi göstermez; kalın, başlık, liste çizer", () => {
    const out = html(report);
    expect(out).not.toMatch(/✦|href=|Doğrulayamadıklarım|Filtre sınıfı|\*\*/);
    expect(out).toContain("<strong>V8 Absolute</strong>");
    expect(out).toMatch(/<h3[^>]*>Süpürge seçimi<\/h3>/);
    expect(out).toMatch(/<h4[^>]*>Farklar<\/h4>/);
    expect(out).toMatch(/<h5[^>]*>Eksiler<\/h5><ul[^>]*><li>Ağır\.<\/li>/);
  });

  it("araştırılamayan konuyu başlıksız tek paragrafta söyler", () => {
    const out = html({ ...report, gaps: ["Xiaomi için güvenilir ürün bilgisine ulaşamadım."] });
    expect(out).toContain("<p>Xiaomi için güvenilir ürün bilgisine ulaşamadım.</p>");
  });

  it("model metnindeki HTML ve bağlantı metin olarak kalır", () => {
    const out = html({
      ...report,
      verdict: [sentence("<img src=x onerror=1> [tıkla](javascript:alert(1))")],
    });
    expect(out).not.toMatch(/<img|<a /);
  });

  it("karar yoksa tek doğal cümle yazar", () => {
    expect(html({ ...report, verdict: [] })).toContain("net bir karar vermeye yetmiyor");
  });

  it("yoğun paragrafı böler, öncekine yaslanan cümleyi ayırmaz", () => {
    const list = ["A.", "B.", "C.", "Bu yüzden D.", "E.", "F."].map((t) => sentence(t));
    expect(paragraphs(list).map((g) => g.length)).toEqual([4, 2]);
    expect(paragraphs(list.slice(0, 4)).map((g) => g.length)).toEqual([4]);
  });

  it("aynı sayfayı tek satırda toplar ve yalnız cevapta kullanılan bilgiyi dayanak gösterir", () => {
    const entries = sourceEntries(report, claims);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      publisher: "dyson.com.tr",
      supports: ["Dyson V8: pil ömrü"],
    });
    const out = renderToStaticMarkup(createElement(ResearchSources, { entries }));
    expect(out).toContain("Kaynaklar · 1");
    expect(out).not.toContain("<details open");
    expect(out).toContain('rel="nofollow noopener noreferrer"');
    expect(out).not.toContain("<img");
  });

  it("tek ürün için tablo yoktur; uzun kaynak cümlesi hücre olmaz", () => {
    const row = (attribute: string, ...values: string[]) => ({
      attribute,
      cells: values.map((value, i) => ({ entity: `m${i}`, value, claimId: `c${i}` })),
    });
    const table = [row("Hazne", "1 L", "0,4 L"), row("Başlık", "kısa", "x".repeat(80))];
    expect(comparisonRows(table, 1)).toEqual([]);
    expect(comparisonRows(table, 2).map((r) => r.attribute)).toEqual(["Hazne"]);
  });

  it("satış bağlantısı yokluğu ile bütçe aşımını ayrı ve tek cümlede söyler", () => {
    expect(purchaseNotes(["A", "B"], ["A", "B"], [])).toEqual([
      "Bu modeller için şu anda doğrulanmış bir satış bağlantısı bulunmuyor.",
    ]);
    expect(purchaseNotes(["A", "B"], ["A"], ["B"])).toEqual([
      "A için şu anda doğrulanmış bir satış bağlantısı bulunmuyor.",
      "B için bulduğum satış seçenekleri bütçenin üzerinde.",
    ]);
    expect(purchaseNotes(["A"], [], [])).toEqual([]);
  });
});

describe("catalogLookups (karar 0348)", () => {
  it("hazır kartlar, eşleştirmesi yetişmeyen modelin yeni aramasını beklemez", () => {
    expect(
      catalogLookups(["Puma CA Pro", "Nike Dunk", "Nike Killshot"], {
        "Nike Dunk": [1, 2],
        "Nike Killshot": [],
      }),
    ).toEqual([
      { entity: "Nike Dunk", ids: [1, 2] },
      { entity: "Nike Killshot", ids: [] },
    ]);
  });

  it("koşuda hiç ürün bulunmadıysa yalnız bakılmamış modeller aranır", () => {
    expect(catalogLookups(["A", "B"], { A: [] })).toEqual([
      { entity: "A", ids: [] },
      { entity: "B", ids: null },
    ]);
  });
});
