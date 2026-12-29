/**
 * Trend sezon/yayin takvimi sozlesmesi (karar 0319). Saf fonksiyonlar: veritabani, saat ya da
 * ortam okumaz; `now` disaridan gelir. Istek yolu yalnizca hesaplar, zamanlanmis is yoktur.
 *
 * Statu (draft/published/archived) editoryal yasam dongusudur; takvim yayindaki koleksiyonun
 * otomatik gorunurlugudur. Pencere uclari anlik (timestamptz) olarak karsilastirilir: baslangic
 * DAHIL, bitis HARIC. Saklanan mevcut tarihler (UTC gece yarisi tohumlari dahil) oldugu gibi
 * yorumlanir; Europe/Istanbul gun siniri yalnizca yeni girilen tarihler icin yardimcilarla uretilir.
 */

export type TrendPhase = "permanent" | "live" | "upcoming" | "ended" | "unscheduled";

export interface TrendScheduleInput {
  trendType: string;
  activeFrom: Date | null;
  activeUntil: Date | null;
}

/** Bayrak (varsayilan kapali): acik degilse okuma katmani eski davranisi korur. */
export function isTrendSchedulePolicyEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.TRENDS_SCHEDULE_POLICY?.trim() === "on";
}

/**
 * Evergreen: pencere yok sayilir (`permanent`). Sezonluk/kampanya: iki uc de bos = `unscheduled`;
 * `now < activeFrom` = `upcoming`; `now >= activeUntil` = `ended`; aksi `live`. Bos uc sinirsizdir.
 */
export function trendPhase(trend: TrendScheduleInput, now: Date): TrendPhase {
  if (trend.trendType === "evergreen") return "permanent";
  if (trend.activeFrom === null && trend.activeUntil === null) return "unscheduled";
  if (trend.activeFrom && now < trend.activeFrom) return "upcoming";
  if (trend.activeUntil && now >= trend.activeUntil) return "ended";
  return "live";
}

/** Ana sayfa, One Cikanlar, kategori, tema ve Tum koleksiyonlar listelemelerinde gorunur mu. */
export function isTrendListed(phase: TrendPhase): boolean {
  return phase === "permanent" || phase === "live" || phase === "unscheduled";
}

/** `featured` bayragi yalniz listelenen fazlarda etkilidir; sezon disinda silinmez, uyur. */
export function isTrendEffectivelyFeatured(featured: boolean, phase: TrendPhase): boolean {
  return featured && isTrendListed(phase);
}

/**
 * Dogrudan URL indekslenebilir mi (`false` = `noindex`). Yaklasan koleksiyon ve biten kampanya
 * noindex; biten sezonluk mevcut SEO'yu korur (karar 0158).
 */
export function isTrendIndexable(phase: TrendPhase, trendType: string): boolean {
  if (phase === "upcoming") return false;
  if (phase === "ended") return trendType === "seasonal";
  return true;
}

/** Sitemap uyeligi indekslenebilirlikle aynidir: haritada olan sayfa noindex olmaz. */
export function isTrendInSitemap(phase: TrendPhase, trendType: string): boolean {
  return isTrendIndexable(phase, trendType);
}

/** Dogrudan URL'de sezon notu gosterilsin mi (biten sezonluk). */
export function trendNeedsSeasonNote(phase: TrendPhase, trendType: string): boolean {
  return phase === "ended" && trendType === "seasonal";
}

// ---- Europe/Istanbul gun sinirlari (UTC+3 sabit; Turkiye'de yaz saati yok) ----

const ISTANBUL_OFFSET_HOURS = 3;
const DAY_MS = 86_400_000;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDay(day: string): number {
  const match = DAY_RE.exec(day);
  if (!match) throw new Error("Gün YYYY-AA-GG biçiminde olmalı.");
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const utc = Date.UTC(year, month - 1, date);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== date
  ) {
    throw new Error("Geçersiz tarih.");
  }
  return utc;
}

/** Istanbul gununun baslangici (00:00 TSI) anlik olarak. */
export function istanbulDayStart(day: string): Date {
  return new Date(parseDay(day) - ISTANBUL_OFFSET_HOURS * 3_600_000);
}

/** Anlik zamanin Istanbul'daki takvim gunu (`YYYY-MM-DD`). */
export function istanbulDayOf(instant: Date): string {
  return new Date(instant.getTime() + ISTANBUL_OFFSET_HOURS * 3_600_000).toISOString().slice(0, 10);
}

/**
 * Gun bazli pencere: ilk gun 00:00 TSI'den (dahil) son gunun SONRAKI gun 00:00 TSI'sine (haric).
 * "Son gun dahil" girisinin saklanan karsiligidir. Bos gun = sinirsiz uc.
 */
export function istanbulWindowFromDays(
  firstDay: string | null,
  lastDay: string | null,
): { activeFrom: Date | null; activeUntil: Date | null } {
  const activeFrom = firstDay ? istanbulDayStart(firstDay) : null;
  const activeUntil = lastDay ? new Date(istanbulDayStart(lastDay).getTime() + DAY_MS) : null;
  if (activeFrom && activeUntil && activeFrom >= activeUntil) {
    throw new Error("Başlangıç günü bitiş gününden sonra olamaz.");
  }
  return { activeFrom, activeUntil };
}

/** Saklanan pencerenin Istanbul gun gosterimi: son gun = bitis aninin bir onceki gunu. */
export function istanbulDaysFromWindow(window: {
  activeFrom: Date | null;
  activeUntil: Date | null;
}): { firstDay: string | null; lastDay: string | null } {
  return {
    firstDay: window.activeFrom ? istanbulDayOf(window.activeFrom) : null,
    lastDay: window.activeUntil ? istanbulDayOf(new Date(window.activeUntil.getTime() - 1)) : null,
  };
}

/** Anlik, Istanbul gun baslangicinda mi (yeni girilen tarihler icin zorunlu; eskiler muaf). */
export function isIstanbulDayBoundary(instant: Date): boolean {
  return (instant.getTime() + ISTANBUL_OFFSET_HOURS * 3_600_000) % DAY_MS === 0;
}

/**
 * Gun dizgisini bir yil ileri alir (+1 yil tasi). 29 Subat'ta hedef yil artik degilse 28 Subat.
 * Yalnizca takvim gunu uzerinde calisir; saat dilimi sorunu yoktur.
 */
export function shiftDayOneYear(day: string): string {
  const utc = new Date(parseDay(day));
  const year = utc.getUTCFullYear() + 1;
  const month = utc.getUTCMonth();
  let date = utc.getUTCDate();
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  if (date > last) date = last;
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
}

// ---- Yonetim uyarilari (statu ile takvim fazi ayri degerlendirilir) ----

export type TrendScheduleWarning =
  | "published_ended"
  | "published_upcoming"
  | "featured_inactive"
  | "seasonal_unscheduled"
  | "campaign_incomplete"
  | "draft_expired"
  | "evergreen_window";

export function trendScheduleWarnings(trend: {
  status: string;
  featured: boolean;
  trendType: string;
  activeFrom: Date | null;
  activeUntil: Date | null;
  phase: TrendPhase;
}): TrendScheduleWarning[] {
  const out: TrendScheduleWarning[] = [];
  const published = trend.status === "published";
  const inactive = trend.phase === "ended" || trend.phase === "upcoming";
  if (published && trend.phase === "ended") out.push("published_ended");
  if (published && trend.phase === "upcoming") out.push("published_upcoming");
  if (published && trend.featured && inactive) out.push("featured_inactive");
  if (trend.status !== "archived") {
    if (trend.trendType === "seasonal" && trend.phase === "unscheduled") {
      out.push("seasonal_unscheduled");
    }
    if (trend.trendType === "campaign" && (!trend.activeFrom || !trend.activeUntil)) {
      out.push("campaign_incomplete");
    }
  }
  if (trend.status === "draft" && trend.phase === "ended") out.push("draft_expired");
  if (trend.trendType === "evergreen" && (trend.activeFrom || trend.activeUntil)) {
    out.push("evergreen_window");
  }
  return out;
}

/**
 * Yeni/degisen takvim kurallari (sunucu ve istemci ortak): degisen uc Istanbul gun baslangicinda
 * olmali; yeni ya da turu/tarihi degisen kampanyada iki tarih zorunlu. Ilgisiz alan kaydinda
 * degismeyen (eski, gun sinirinda olmayabilen) tarihler muaftir. Hata yoksa `null`.
 */
export function validateTrendSchedule(
  next: TrendScheduleInput,
  previous: TrendScheduleInput | null,
): string | null {
  const sameInstant = (a: Date | null, b: Date | null) =>
    (a?.getTime() ?? null) === (b?.getTime() ?? null);
  const fromChanged = !previous || !sameInstant(previous.activeFrom, next.activeFrom);
  const untilChanged = !previous || !sameInstant(previous.activeUntil, next.activeUntil);
  if (fromChanged && next.activeFrom && !isIstanbulDayBoundary(next.activeFrom)) {
    return "Yayın başlangıcı Europe/Istanbul gün başlangıcı (00:00) olmalı.";
  }
  if (untilChanged && next.activeUntil && !isIstanbulDayBoundary(next.activeUntil)) {
    return "Yayın bitişi son günün ertesi 00:00 (Europe/Istanbul) olmalı.";
  }
  if (next.trendType === "campaign") {
    const typeChanged = previous?.trendType !== "campaign";
    if ((typeChanged || fromChanged || untilChanged) && (!next.activeFrom || !next.activeUntil)) {
      return "Kampanya için başlangıç ve bitiş günü zorunlu.";
    }
  }
  return null;
}

export type TrendScheduleNote = "season_ended" | "campaign_ended" | "upcoming";

/** Dogrudan URL'de gosterilecek sade bilgilendirme; yoksa `null`. */
export function trendScheduleNote(phase: TrendPhase, trendType: string): TrendScheduleNote | null {
  if (phase === "upcoming") return "upcoming";
  if (phase !== "ended") return null;
  if (trendType === "seasonal") return "season_ended";
  if (trendType === "campaign") return "campaign_ended";
  return null;
}
