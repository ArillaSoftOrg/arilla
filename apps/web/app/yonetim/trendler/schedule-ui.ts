import {
  isIstanbulDayBoundary,
  istanbulDaysFromWindow,
  istanbulWindowFromDays,
  type TrendPhase,
  type TrendScheduleWarning,
  trendPhase,
  validateTrendSchedule,
} from "@arilla/core/trend-schedule";

/** Takvim fazi etiketi; kampanyada "Sezon dışı" yerine "Bitti". */
export function phaseLabel(phase: TrendPhase, trendType: string): string {
  switch (phase) {
    case "permanent":
      return "Kalıcı";
    case "live":
      return "Sezonda";
    case "upcoming":
      return "Yaklaşıyor";
    case "ended":
      return trendType === "campaign" ? "Bitti" : "Sezon dışı";
    case "unscheduled":
      return "Takvimsiz";
  }
}

export const PHASE_TONE: Record<TrendPhase, "success" | "neutral" | "warning"> = {
  permanent: "neutral",
  live: "success",
  upcoming: "warning",
  ended: "warning",
  unscheduled: "warning",
};

export const WARNING_TEXT: Record<TrendScheduleWarning, string> = {
  published_ended: "Yayında ama takvimi bitti.",
  published_upcoming: "Yayında ama takvimi henüz başlamadı.",
  featured_inactive: "Öne çıkan işaretli ama sezon dışı; öne çıkanlarda etkisiz.",
  seasonal_unscheduled: "Sezonluk ama takvimi yok; her zaman listelenir.",
  campaign_incomplete: "Kampanyada başlangıç ve bitiş günü ikisi de gerekli.",
  draft_expired: "Taslak ama takvimi çoktan bitti; yeniden planla ya da arşivle.",
  evergreen_window: "Kalıcı koleksiyonda tarih yok sayılır.",
};

/** Takvim filtresi (sorgu parametresi `takvim`). */
export const SCHEDULE_FILTERS = [
  ["kalici", "Kalıcı"],
  ["sezonda", "Sezonda"],
  ["yaklasan", "Yaklaşan"],
  ["bitti", "Biten"],
  ["takvimsiz", "Takvimsiz"],
  ["uyari", "Uyarılı"],
] as const;

export function matchesScheduleFilter(
  key: string,
  row: { phase: TrendPhase; warnings: readonly unknown[] },
): boolean {
  switch (key) {
    case "kalici":
      return row.phase === "permanent";
    case "sezonda":
      return row.phase === "live";
    case "yaklasan":
      return row.phase === "upcoming";
    case "bitti":
      return row.phase === "ended";
    case "takvimsiz":
      return row.phase === "unscheduled";
    case "uyari":
      return row.warnings.length > 0;
    default:
      return true;
  }
}

const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

/** `2026-10-31` → `31 Eki 2026` (saat dilimi dönüşümü yok; gün dizgisi olduğu gibi). */
export function formatDay(day: string | null): string {
  if (!day) return "—";
  const [year, month, date] = day.split("-").map(Number);
  return `${date} ${MONTHS[(month ?? 1) - 1]} ${year}`;
}

/** Listedeki pencere metni (Europe/Istanbul günleri, son gün dahil). */
export function formatWindow(activeFrom: Date | null, activeUntil: Date | null): string {
  const { firstDay, lastDay } = istanbulDaysFromWindow({ activeFrom, activeUntil });
  return `${formatDay(firstDay)} – ${formatDay(lastDay)}`;
}

/** Uclardan biri Istanbul gun sinirinda degilse (eski/UTC tohum) true. */
export function hasLegacyBoundary(activeFrom: Date | null, activeUntil: Date | null): boolean {
  return [activeFrom, activeUntil].some((value) => value && !isIstanbulDayBoundary(value));
}

/** Formdaki gün girdisini saklanacak ISO'ya çevirir; dokunulmamış alan özgün değeri korur. */
export function dayInputToIso(
  day: string,
  original: string | null,
  kind: "first" | "last",
): string | null {
  if (!day) return null;
  if (original) {
    const days = istanbulDaysFromWindow({
      activeFrom: kind === "first" ? new Date(original) : null,
      activeUntil: kind === "last" ? new Date(original) : null,
    });
    if ((kind === "first" ? days.firstDay : days.lastDay) === day) return original;
  }
  const window =
    kind === "first" ? istanbulWindowFromDays(day, null) : istanbulWindowFromDays(null, day);
  return (kind === "first" ? window.activeFrom : window.activeUntil)?.toISOString() ?? null;
}

export interface ScheduleCheck {
  error: string | null;
  from: string | null;
  until: string | null;
  phase: TrendPhase;
}

/** İstemci doğrulaması: sunucudaki `validateTrendSchedule` ile aynı işlev. */
export function checkSchedule(input: {
  trendType: string;
  firstDay: string;
  lastDay: string;
  initial: { trendType: string; activeFrom: string | null; activeUntil: string | null } | null;
  now: Date;
}): ScheduleCheck {
  const from = dayInputToIso(input.firstDay, input.initial?.activeFrom ?? null, "first");
  const until = dayInputToIso(input.lastDay, input.initial?.activeUntil ?? null, "last");
  const next = {
    trendType: input.trendType,
    activeFrom: from ? new Date(from) : null,
    activeUntil: until ? new Date(until) : null,
  };
  const phase = trendPhase(next, input.now);
  if (next.activeFrom && next.activeUntil && next.activeFrom >= next.activeUntil) {
    return { error: "Başlangıç günü bitiş gününden sonra olamaz.", from, until, phase };
  }
  const previous = input.initial
    ? {
        trendType: input.initial.trendType,
        activeFrom: input.initial.activeFrom ? new Date(input.initial.activeFrom) : null,
        activeUntil: input.initial.activeUntil ? new Date(input.initial.activeUntil) : null,
      }
    : null;
  return { error: validateTrendSchedule(next, previous), from, until, phase };
}

/** Canlı yayın özeti (editör). */
export function scheduleSummary(input: {
  trendType: string;
  firstDay: string;
  lastDay: string;
  phase: TrendPhase;
  policyEnabled: boolean;
}): string[] {
  const lines: string[] = [];
  if (input.trendType === "evergreen") {
    lines.push("Kalıcı koleksiyon: tarih penceresi yok sayılır, her zaman listelenir.");
    return lines;
  }
  const { firstDay, lastDay, trendType } = {
    firstDay: input.firstDay,
    lastDay: input.lastDay,
    trendType: input.trendType,
  };
  if (!firstDay && !lastDay) {
    lines.push(
      trendType === "campaign"
        ? "Kampanya için başlangıç ve bitiş günü girilmeli."
        : "Takvim yok: koleksiyon her zaman listelenir. Sezonluk koleksiyona gün girmen önerilir.",
    );
  } else {
    lines.push(
      `${firstDay ? `${formatDay(firstDay)} günü 00:00'dan itibaren listelenir` : "Başlangıç sınırı yok"}; ${
        lastDay
          ? `${formatDay(lastDay)} günü sonuna kadar (bu gün dahil) listede kalır`
          : "bitiş sınırı yok"
      }.`,
    );
    lines.push(
      trendType === "campaign"
        ? "Bitince listelerden çıkar; adresi açık kalır ama arama motorlarına kapanır."
        : "Bitince listelerden çıkar; adresi açık kalır, sezon notu gösterilir ve arama görünürlüğü korunur.",
    );
  }
  lines.push("Saat dilimi: Europe/Istanbul.");
  lines.push(
    input.policyEnabled
      ? "Takvim politikası açık: bu gün sınırları public listeleri belirler."
      : "Takvim politikası KAPALI: bu tarihler şu an public listeleri etkilemez; yalnız açıldığında geçerli olur.",
  );
  return lines;
}
