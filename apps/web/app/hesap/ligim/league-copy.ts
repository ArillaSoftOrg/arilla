import type { LeagueDayView, LeagueEntry, LeagueOverview, LeagueWeekView } from "@arilla/core";

const dayFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const weekdayFormat = new Intl.DateTimeFormat("tr-TR", { weekday: "long", timeZone: "UTC" });
const timeFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Istanbul",
});

const asDate = (day: string) => new Date(`${day}T00:00:00Z`);

export const formatDay = (day: string): string => dayFormat.format(asDate(day));
export const formatWeekday = (day: string): string => weekdayFormat.format(asDate(day));
export const formatMoment = (iso: string): string => timeFormat.format(new Date(iso));
export const formatRange = (start: string, end: string): string =>
  `${formatDay(start)} – ${formatDay(end)}`;

export function remainingText(weekEndsAt: string, now: number = Date.now()): string {
  const hours = Math.max(0, Math.floor((Date.parse(weekEndsAt) - now) / 3_600_000));
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days} gün ${hours % 24} saat kaldı`;
  return hours > 0 ? `${hours} saat kaldı` : "1 saatten az kaldı";
}

export const ENTRY_LABELS: Record<LeagueEntry["slot"], string> = {
  research_1: "Günün ilk araştırması",
  research_2: "İkinci araştırma",
  action: "Ürün işlemi",
};

const ACTION_LABELS: Record<LeagueEntry["kind"], string> = {
  research: "Araştırma",
  save: "Ürünü kaydetme",
  alert: "Fiyat alarmı",
  compare: "Ürün karşılaştırma",
};

export const entryLabel = (entry: LeagueEntry): string =>
  entry.slot === "action" ? ACTION_LABELS[entry.kind] : ENTRY_LABELS[entry.slot];

export const DAY_STATE_LABELS: Record<LeagueDayView["state"], string> = {
  active: "Aktif gün",
  today: "Bugün, henüz araştırma yok",
  missed: "Araştırma yok",
  future: "Gelecek gün",
  before_join: "Katılımdan önce",
};

export const OUTCOME_LABELS: Record<LeagueWeekView["outcome"], string> = {
  promoted: "Yükseldin",
  held: "Ligini korudun",
  demoted: "Lig düştü",
  exempt: "Sistem kapalıydı, ligin korundu",
};

/** Cubugun hedefi: yukselme LP'si; en ust ligde Zirve haftasi LP'si. */
export function progressTarget(overview: Pick<LeagueOverview, "promoteLp">): number {
  return overview.promoteLp ?? 60;
}

export function daysText(overview: LeagueOverview): string {
  return overview.promoteDays === null
    ? `${overview.activeDays} aktif gün`
    : `${overview.activeDays} / ${overview.promoteDays} aktif gün`;
}
