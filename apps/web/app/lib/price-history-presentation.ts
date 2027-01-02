/**
 * Fiyat geçmişi grafiğinin sunum modeli (karar 0168, 0369, 0416). Web grafiği ve mobil API aynı
 * modeli okur: dönem, uç değer, boşluk, eksen ve cümleler yalnız burada kurulur. Saf işlev;
 * istemci bileşeni de import eder.
 */
import type { MobilePriceHistory, MobilePriceHistoryRange } from "@arilla/core";
import {
  availableRanges,
  buildHistoryView,
  dayNumber,
  defaultRange,
  formatHistoryDate,
  type HistoryObservation,
  type HistoryRange,
  sortObservations,
  validObservations,
  yDomain,
} from "@arilla/core/price-history-view";
import {
  DIRECTION_WORD,
  formatChangeAmount,
  formatMoney,
  shortDate,
} from "../urun/[slug]/price-history-format.ts";

export interface PriceHistoryInput {
  points: readonly HistoryObservation[];
  currency: string;
  today: string;
  horizonDays: number;
  unverified?: boolean;
  coverageNote?: string | null;
}

export function presentPriceHistory({
  points,
  currency,
  today,
  horizonDays,
  unverified = false,
  coverageNote = null,
}: PriceHistoryInput): MobilePriceHistory {
  const sorted = sortObservations(validObservations(points));
  const money = (minor: number) => formatMoney(minor, currency);
  const indexOfDate = (date: string) => sorted.findIndex((point) => point.date === date);

  function present(range: HistoryRange): MobilePriceHistoryRange {
    const view = buildHistoryView(sorted, range.key, today);
    const pts = view.points;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const from = sorted.length - pts.length;
    const sparse = pts.length < 2;

    // x alanı: dönem başı (yoksa ilk gözlem) -> bugün/son gözlem. Veri olmayan aralık boş kalır.
    let x0 = first ? dayNumber(first.date) : dayNumber(today);
    if (view.windowStart) x0 = dayNumber(view.windowStart);
    let x1 = Math.max(dayNumber(today), last ? dayNumber(last.date) : 0);
    if (x1 - x0 < 6) {
      x0 -= 3;
      x1 += 3;
    }
    const xDays = [x0, Math.round(x0 + (x1 - x0) / 3), Math.round(x0 + ((x1 - x0) * 2) / 3), x1];

    // Boş seride grafik hiç çizilmez; bu yedek yalnızca hesapların tanımlı kalması içindir.
    const [yLo, yHi] =
      view.min && view.max ? yDomain(view.min.priceMinor, view.max.priceMinor) : [0, 100];
    // Büyük aralıkta tam birime yuvarlanır (okunaklı eksen), küçükte kuruş/cent korunur.
    const tickStep = yHi - yLo >= 1000 ? 100 : 1;
    const roundTick = (v: number) => Math.round(v / tickStep) * tickStep;

    const extremesDiffer = view.min && view.max && view.min.priceMinor !== view.max.priceMinor;
    const change = view.change;
    const stats: MobilePriceHistoryRange["stats"] = sparse
      ? []
      : [
          {
            label: "En düşük",
            value: view.min ? money(view.min.priceMinor) : "—",
            note: view.min ? formatHistoryDate(view.min.date) : null,
            direction: null,
          },
          {
            label: "En yüksek",
            value: view.max ? money(view.max.priceMinor) : "—",
            note: view.max ? formatHistoryDate(view.max.date) : null,
            direction: null,
          },
          ...(view.average !== null
            ? [
                {
                  label: "Ortalama",
                  value: money(view.average),
                  note: "gözlenen günler",
                  direction: null,
                },
              ]
            : []),
          {
            label: "Değişim",
            value: !change
              ? "—"
              : change.direction === "flat"
                ? "Değişmedi"
                : `${formatChangeAmount(change, currency)} ${DIRECTION_WORD[change.direction]}`,
            note: change
              ? `${formatHistoryDate(change.fromDate)} → ${formatHistoryDate(change.toDate)}`
              : null,
            direction: change?.direction ?? null,
          },
        ];

    const notes = [
      `${
        currency === "TRY"
          ? "Fiyatlar TL cinsindendir."
          : `Fiyatlar ${currency} cinsindendir; TL'ye çevrilmedi.`
      } ${sparse ? "Gösterilen fiyat" : "Her nokta"} o gün gözlenen en düşük fiyattır. Tarih, fiyatın kontrol edildiği gündür; fiyatın değiştiği gün olmayabilir.`,
    ];
    if (pts.length === 2) {
      notes.push(
        "Yalnızca iki gözlem var. Aradaki fiyatlar bilinmiyor, bu yüzden çizgi çizilmedi.",
      );
    }
    const firstEver = sorted[0];
    if (sorted.length > 1 && view.uncoveredDays > 0 && firstEver) {
      notes.push(
        `Kayıtlar ${formatHistoryDate(firstEver.date)} tarihinde başlıyor; bu dönemin ilk ${view.uncoveredDays} günü için veri yok.`,
      );
    }
    for (const gap of view.gaps) {
      notes.push(
        `${formatHistoryDate(gap.from)} – ${formatHistoryDate(gap.to)} arasında ${gap.days} gün gözlem yok (kesikli çizgi).`,
      );
    }
    if (unverified || view.stale) {
      notes.push(
        view.daysSinceLast !== null
          ? `Son gözlem ${view.daysSinceLast} gün önce. Güncel fiyat doğrulanamadı, fiyat değişmiş olabilir.`
          : "Güncel fiyat doğrulanamadı.",
      );
    }
    if (coverageNote) notes.push(coverageNote);

    return {
      key: range.key,
      label: range.label,
      from,
      // Karar 0369: tek gözlemde grafik, uç değer ve değişim yoktur; fiyat ve tarih söylenir.
      sparse: !sparse
        ? null
        : first
          ? {
              price: money(first.priceMinor),
              lines: [
                `${formatHistoryDate(first.date)} tarihinde gözlendi.`,
                sorted.length > 1
                  ? "Bu dönemde tek gözlem var. Değişimi görmek için daha uzun bir dönem seç."
                  : "Tek fiyat gözlemi var. Geçmiş, sonraki gözlemlerle birlikte burada oluşacak.",
              ],
            }
          : { price: null, lines: ["Seçilen dönemde fiyat gözlemi yok."] },
      stats,
      drawLine: pts.length >= 3,
      gapEnds: view.gaps.map((gap) => indexOfDate(gap.to)),
      noDataUntilDay:
        view.uncoveredDays > 0 && first && firstEver ? dayNumber(firstEver.date) : null,
      x: {
        min: x0,
        max: x1,
        ticks: xDays.map((day) => ({
          day,
          label: shortDate(new Date(day * 86_400_000).toISOString().slice(0, 10)),
        })),
      },
      y: {
        min: yLo,
        max: yHi,
        ticks: [roundTick(yLo), roundTick((yLo + yHi) / 2), roundTick(yHi)].map((value) => ({
          value,
          label: money(value),
        })),
      },
      minIndex: extremesDiffer && view.min ? indexOfDate(view.min.date) : null,
      maxIndex: extremesDiffer && view.max ? indexOfDate(view.max.date) : null,
      ariaLabel:
        view.min && view.max
          ? `Fiyat grafiği, ${pts.length} gözlem. En düşük ${money(view.min.priceMinor)}, en yüksek ${money(view.max.priceMinor)}.`
          : "Fiyat grafiği, gözlem yok.",
      notes,
    };
  }

  return {
    showRanges: sorted.length > 1,
    defaultRange: defaultRange(points, today, horizonDays),
    points: sorted.map((point) => ({
      date: point.date,
      day: dayNumber(point.date),
      priceMinor: point.priceMinor,
      priceText: money(point.priceMinor),
      dateText: formatHistoryDate(point.date),
    })),
    ranges: availableRanges(horizonDays).map(present),
  };
}
