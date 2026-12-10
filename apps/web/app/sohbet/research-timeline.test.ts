import { readFileSync } from "node:fs";
import {
  appendTimelineEvent,
  buildResearchTimeline,
  type TimelineEventInput,
} from "@arilla/core/research-timeline";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResearchTimeline } from "./research-timeline.tsx";
import { stepLabel, TIMELINE_COPY, timelineSummary } from "./research-timeline-copy.ts";

const ev = (
  seq: number,
  kind: string,
  payload: Record<string, unknown> = {},
): TimelineEventInput => ({ seq, kind, payload });
const REAL = [
  ev(1, "stage", { stage: "interpreted" }),
  ev(2, "stage", { stage: "searching" }),
  ev(3, "results", { count: 24 }),
  ev(4, "done", { outcome: "ok" }),
];
const html = (events: TimelineEventInput[]) =>
  renderToStaticMarkup(
    createElement(ResearchTimeline, { timeline: buildResearchTimeline(events) }),
  );

describe("araştırma zaman çizelgesi bileşeni", () => {
  it("olay yoksa hiçbir şey çizilmez", () => {
    expect(html([])).toBe("");
  });
  it("çalışırken: açık liste, tek aktif adım (aria-current), sakin canlı bölge, aria-busy", () => {
    const out = html(REAL.slice(0, 2));
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain('aria-current="step"');
    expect(out.match(/aria-current="step"/g)).toHaveLength(1);
    expect(out).toContain('role="status"');
    expect(out).toContain("Katalogda arıyorum");
    expect(out).toContain("İsteğini anladım");
    expect(out).not.toContain("<details");
  });
  it("tamamlanınca daraltılabilir (<details>, kapalı) ve özet satırı var", () => {
    const out = html(REAL);
    expect(out).toContain("<details");
    expect(out).not.toMatch(/<details[^>]*\sopen/);
    expect(out).toContain("Araştırma tamamlandı · 4 adım");
    expect(out).toContain("24 ürün listelendi");
  });
  it("hata/zaman aşımı açık kalır; kesinti yazılır", () => {
    const out = html([
      ev(1, "stage", { stage: "searching" }),
      ev(2, "done", { outcome: "timeout" }),
    ]);
    expect(out).toMatch(/<details[^>]*\sopen/);
    expect(out).toContain("Arama süresi doldu");
    expect(out).toContain("Araştırma tamamlanamadı");
    expect(html([ev(1, "done", { outcome: "cancelled" })])).toContain("Araştırma yarıda kaldı");
  });
  it("durum yalnız renk/şekille değil metinle de verilir (ekran okuyucu)", () => {
    const out = html(REAL);
    expect(out).toContain(", tamamlandı");
    expect(html(REAL.slice(0, 2))).toContain(", devam ediyor");
  });
  it("boş sonuç: sayı 0 'listelenemedi' olarak, hata değil", () => {
    const out = html([
      ev(1, "stage", { stage: "searching" }),
      ev(2, "results", { count: 0 }),
      ev(3, "done", { outcome: "no_results" }),
    ]);
    expect(out).toContain("Eşleşen ürün listelenemedi");
    expect(out).toContain("Eşleşen sonuç bulunamadı");
  });
});

describe("metin: sayı anlamı ve yasaklı sözcükler", () => {
  it("results olayı olmadan biten aramada 'aradım' denmez", () => {
    const out = html([ev(1, "stage", { stage: "searching" }), ev(2, "done", { outcome: "ok" })]);
    expect(out).toContain("Katalog araması başlatıldı");
    expect(out).not.toContain("Katalogda aradım");
  });
  const all = (): string[] => {
    const steps = [
      "understood",
      "searching",
      "results",
      "clarify",
      "actions",
      "comparison",
      "partial_error",
      "completed",
      "no_results",
      "timeout",
      "failed",
      "interrupted",
    ];
    return steps.flatMap((key) =>
      (["done", "active", "failed"] as const).map((state) =>
        stepLabel({ key, state, seq: 1, count: 5 }),
      ),
    );
  };
  it("'bulundu/incelendi/değerlendirildi' denmez: aday ve değerlendirilen sayı olay akışında yok", () => {
    for (const label of all())
      expect(label).not.toMatch(/bulundu|incelendi|değerlendirildi|taranan|aday/i);
    expect(stepLabel({ key: "results", state: "done", seq: 1, count: 24 })).toBe(
      "24 ürün listelendi",
    );
  });
  it("arayüz kuralları: satın al/dupe/ucuz yok, BÜYÜK HARF yok", () => {
    for (const label of [
      ...all(),
      TIMELINE_COPY.summaryFailed,
      TIMELINE_COPY.summaryInterrupted,
      TIMELINE_COPY.summaryDone(3),
    ]) {
      expect(label).not.toMatch(/satın al|dupe|ucuz/i);
      expect(label).not.toMatch(/(?<![\p{L}])[A-ZÇĞİÖŞÜ]{5,}(?![\p{L}])/u);
    }
  });
  it("özet satırı adım sayısını gerçek adımlardan alır", () => {
    expect(timelineSummary(buildResearchTimeline(REAL))).toBe("Araştırma tamamlandı · 4 adım");
  });
});

describe("hareket ve mobil (CSS sözleşmesi)", () => {
  const css = readFileSync(new URL("./sohbet.module.css", import.meta.url), "utf8");
  it("animasyon yalnız prefers-reduced-motion: no-preference altında", () => {
    const m = /@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}\n/.exec(css);
    expect(m?.[1]).toContain("animation: timelinePulse");
    // Medya sorgusu dışında animasyon bildirimi yok (azaltılmış harekette hareket yok):
    const outside = css.replace(
      /@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}\n/,
      "",
    );
    expect(outside).not.toMatch(/animation: timelinePulse/);
  });
  it("mobil: uzun metin taşmaz, dokunma hedefi belirteçle, renk gömülmez", () => {
    const section = css.slice(css.indexOf(".timeline {"));
    expect(section).toContain("overflow-wrap: anywhere");
    expect(section).toContain("minmax(0, 1fr)");
    expect(section).toContain("min-height: var(--size-touch-target)");
    // Yalnız 2px'lik dekoratif bağlantı çizgisi sabit px genişlik taşır.
    expect(section).not.toMatch(/\bwidth:\s*(?!2px)\d+px/);
    expect(section).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });
});

describe("performans: çizelge hesabı ihmal edilebilir", () => {
  it("200 olayda ortalama < 5 ms", () => {
    const many = Array.from({ length: 200 }, (_, i) =>
      ev(
        i + 1,
        i % 3 === 0 ? "stage" : "results",
        i % 3 === 0 ? { stage: "searching" } : { count: i },
      ),
    );
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) buildResearchTimeline(many);
    expect((performance.now() - t0) / 50).toBeLessThan(5);
  });
  it("istemci birikimi yinelenen seq'i eklemez (yeniden bağlanma)", () => {
    let list: TimelineEventInput[] = [];
    for (const e of [...REAL, ...REAL.slice(0, 2)]) list = appendTimelineEvent(list, e);
    expect(list).toHaveLength(4);
  });
});
