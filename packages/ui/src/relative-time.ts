/**
 * Göreli tarih ("5 dakika önce", "dün", "3 gün önce"); 7 günden eskisi kısa tarih. Metin tarayıcının
 * `Intl` Türkçe verisinden gelir, burada sabit metin yok. `now` testte verilir.
 */
export function relativeTimeLabel(iso: string, now: number = Date.now(), locale = "tr-TR"): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diffSeconds = Math.round((then - now) / 1000);
  const abs = Math.abs(diffSeconds);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (abs < 60) return rtf.format(0, "second");
  if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(diffSeconds / 3600), "hour");
  if (abs < 7 * 86_400) {
    const days = Math.round(diffSeconds / 86_400);
    // "dün" kalır; 2 gün ve ötesi sayıyla ("2 gün önce"), "evvelsi gün" değil.
    return days === -1
      ? rtf.format(days, "day")
      : new Intl.RelativeTimeFormat(locale, { numeric: "always" }).format(days, "day");
  }
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    ...(new Date(then).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }),
  }).format(then);
}
