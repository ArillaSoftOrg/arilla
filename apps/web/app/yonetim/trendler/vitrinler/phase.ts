import type { ShowcasePhase } from "@arilla/core";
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
