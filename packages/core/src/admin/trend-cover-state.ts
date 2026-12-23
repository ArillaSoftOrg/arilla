/** Kapak kaydı görünümü ve durumu (karar 0318). Saf; hiçbir modül import etmez (döngü olmasın). */
import type { TrendCoverSourceKind } from "@arilla/db";

export interface FocalPoint {
  x: number;
  y: number;
}

/** Yönetim ekranının gördüğü kapak kaydı (`trend` satırından). */
export interface TrendCoverView {
  heroImageUrl: string;
  mediaKey: string | null;
  focal: FocalPoint | null;
  sourceKind: TrendCoverSourceKind | null;
  note: string | null;
  licenseRef: string | null;
  aiProvider: string | null;
  aiModel: string | null;
}

/** `none` kapak yok; `recorded` kaynak kaydı var; `missing_record` kapak var, kaynak kaydı yok (eski kapak). */
export type TrendCoverState = "none" | "recorded" | "missing_record";

export function trendCoverState(
  heroImageUrl: string | null,
  sourceKind: string | null,
): TrendCoverState {
  if (heroImageUrl === null) return "none";
  return sourceKind === null ? "missing_record" : "recorded";
}

export function roundFocal(value: number | null): number | null {
  return value === null ? null : Math.round(value * 10_000) / 10_000;
}
