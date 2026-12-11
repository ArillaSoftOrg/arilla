import type { Timeline, TimelineStep } from "@arilla/core/research-timeline";

/**
 * Canlı araştırma çizelgesi metinleri (`CHAT_RESEARCH_TIMELINE`). Metin YALNIZ gerçekleşen olayı anlatır; sayı yalnız
 * `results` olayının bildirdiği LİSTELENEN sonuç sayısıdır ("bulundu/incelendi" denmez: aday ya da değerlendirilen
 * ürün sayısı olay akışında yoktur). "Satın al", "dupe", "ucuz" geçmez; ALL CAPS yok.
 */
export const TIMELINE_COPY = {
  region: "Araştırma adımları",
  stateDone: "tamamlandı",
  stateActive: "devam ediyor",
  stateFailed: "tamamlanamadı",
  summaryDone: (steps: number) => `Araştırma tamamlandı · ${steps} adım`,
  summaryFailed: "Araştırma tamamlanamadı",
  summaryInterrupted: "Araştırma yarıda kaldı",
} as const;

/** Aşama etiketi; aktif/tamam ayrımı (ör. "aranıyor" / "arandı") gerçek duruma göre. */
export function stepLabel(step: TimelineStep): string {
  if (step.label) return step.label;
  const active = step.state === "active";
  switch (step.key) {
    case "understood":
      return active ? "İsteğini anlıyorum" : "İsteğini anladım";
    case "searching":
      if (step.detail === "unconfirmed") return "Katalog araması başlatıldı";
      return active ? "Katalogda arıyorum" : "Katalogda aradım";
    case "results":
      if (active && step.count === undefined) return "Sonuçları hazırlıyorum";
      return step.count === 0
        ? "Eşleşen ürün listelenemedi"
        : `${step.count ?? ""} ürün listelendi`.trim();
    case "clarify":
      return "Sana bir soru sordum";
    case "actions":
      return step.count ? `${step.count} seçenek hazır` : "Seçenekler hazır";
    case "comparison":
      return active ? "Seçenekleri karşılaştırıyorum" : "Karşılaştırma hazır";
    case "partial_error":
      return "Bir kaynaktan yanıt alınamadı";
    case "completed":
      return "Tamamlandı";
    case "no_results":
      return "Eşleşen sonuç bulunamadı";
    case "timeout":
      return "Arama süresi doldu";
    case "failed":
      return "Araştırma tamamlanamadı";
    case "interrupted":
      return "Araştırma yarıda kesildi";
    default:
      return step.key;
  }
}

/** Daraltılmış görünümün tek satırlık özeti. */
export function timelineSummary(timeline: Timeline): string {
  if (timeline.status === "failed") return TIMELINE_COPY.summaryFailed;
  if (timeline.status === "interrupted") return TIMELINE_COPY.summaryInterrupted;
  return TIMELINE_COPY.summaryDone(timeline.steps.filter((s) => s.state !== "failed").length);
}

/** Ekran okuyucu için durum sözcüğü. */
export function stateWord(state: TimelineStep["state"]): string {
  return state === "active"
    ? TIMELINE_COPY.stateActive
    : state === "failed"
      ? TIMELINE_COPY.stateFailed
      : TIMELINE_COPY.stateDone;
}
