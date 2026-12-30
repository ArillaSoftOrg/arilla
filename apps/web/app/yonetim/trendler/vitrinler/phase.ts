import {
  SHOWCASE_CARD_LIMIT,
  type ShowcaseAdminRow,
  type ShowcaseMember,
  type ShowcasePhase,
} from "@arilla/core";
import type { StatusTone } from "../../admin-ui.tsx";

export const SHOWCASE_PHASE: Record<ShowcasePhase, { label: string; tone: StatusTone }> = {
  draft: { label: "Taslak", tone: "neutral" },
  scheduled: { label: "Zamanlanmış", tone: "warning" },
  live: { label: "Yayında", tone: "success" },
  ended: { label: "Süresi doldu", tone: "warning" },
  archived: { label: "Arşivde", tone: "neutral" },
};

export function showcaseWindow(firstDay: string | null, lastDay: string | null): string {
  if (!firstDay && !lastDay) return "Süresiz";
  const tr = (day: string) => day.split("-").reverse().join(".");
  return `${firstDay ? tr(firstDay) : "…"} – ${lastDay ? tr(lastDay) : "…"}`;
}

/** Vitrin sayfada çizilmiyorsa nedeni; çiziliyorsa `null`. */
export function showcaseAbsence(showcase: ShowcaseAdminRow): string | null {
  if (showcase.shown) return null;
  if (showcase.phase !== "live") return PHASE_ABSENCE[showcase.phase];
  if (!showcase.isVisible) return "tema gizli";
  if (showcase.liveMemberCount === 0) return "gösterilebilir koleksiyon yok";
  return "görünen vitrin sınırının dışında";
}

const PHASE_ABSENCE = {
  draft: "yayınlanmadı",
  scheduled: "başlangıç günü gelmedi",
  ended: "bitiş günü geçti",
  archived: "arşivde",
} as const;

/** Üyenin önizlemedeki durumu: kartı çiziliyor mu, çizilmiyorsa neden. */
export function memberNote(member: ShowcaseMember, drawn: boolean): string {
  const reason = member.hidden;
  if (!reason) {
    return drawn ? "Kartı gösterilir" : `Gösterilmez: ilk ${SHOWCASE_CARD_LIMIT} kartın dışında`;
  }
  if (reason.kind === "status") return "Gösterilmez: koleksiyon yayında değil";
  if (reason.kind === "products") {
    return `Gösterilmez: en az ${reason.required} uygun ürün gerekli, ${reason.showable} var (bağlı ${reason.linked}; uygun = yayında, görselli, fiyatlı, stokta)`;
  }
  return reason.phase === "upcoming"
    ? "Gösterilmez: koleksiyon takvimi başlamadı"
    : "Gösterilmez: koleksiyon takvimi bitti";
}
