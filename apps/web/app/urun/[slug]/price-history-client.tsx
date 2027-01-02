"use client";

import type { HistoryObservation } from "@arilla/core/price-history-view";
import { type KeyboardEvent, type PointerEvent, useEffect, useId, useMemo, useState } from "react";
import { presentPriceHistory } from "../../lib/price-history-presentation.ts";
import styles from "./price-history.module.css";
import { DIRECTION_GLYPH } from "./price-history-format.ts";

export interface PriceHistoryClientProps {
  points: readonly HistoryObservation[];
  currency: string;
  /** Sunucu "bugün"ü (Europe/Istanbul): SSR ve hidrasyon aynı pencereyi görür. */
  today: string;
  /** Sorgulanan en uzun dönem (gün); daha uzun dönem düğmesi gösterilmez. */
  horizonDays: number;
  /** Teklif güncel doğrulanamıyorsa: son fiyat güncelmiş gibi sunulmaz. */
  unverified?: boolean;
  /** Varyant bazlı seri: kapsam notu. */
  coverageNote?: string | null;
}

const MARGIN = { top: 16, right: 14, bottom: 28, left: 84 };
/** Nokta işaretleri bu sayıdan sonra yalnızca uç değerlerde ve etkin noktada çizilir. */
const MAX_DOTS = 40;

function heightFor(width: number): number {
  return width < 420 ? 200 : 240;
}

/**
 * Etkileşimli fiyat grafiği (karar 0168). Kütüphanesiz SVG. Ölçek zaman orantılıdır;
 * y ekseni en az %10'luk bir alan gösterir, böylece küçük oynama büyük görünmez.
 * Veri sentezlenmez: 1-2 gözlemde yalnızca nokta, 3+ gözlemde çizgi; uzun boşluklar
 * kesikli çizilir ve ilk gözlemden önceki dönem "kayıt yok" olarak işaretlenir.
 */
export function PriceHistoryClient({
  points,
  currency,
  today,
  horizonDays,
  unverified = false,
  coverageNote = null,
}: PriceHistoryClientProps) {
  const model = useMemo(
    () => presentPriceHistory({ points, currency, today, horizonDays, unverified, coverageNote }),
    [points, currency, today, horizonDays, unverified, coverageNote],
  );
  const [range, setRange] = useState<string>(() => model.defaultRange);
  const [active, setActive] = useState<number | null>(null);
  const [width, setWidth] = useState(640);
  // Grafik yalnızca yeterli gözlem varken çizilir; ölçüm düğüm sonradan gelse de bağlanır.
  const [plot, setPlot] = useState<HTMLDivElement | null>(null);
  const readoutId = useId();

  useEffect(() => {
    if (!plot) return;
    setWidth(Math.max(240, Math.round(plot.clientWidth)));
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setWidth(Math.max(240, Math.round(w)));
    });
    observer.observe(plot);
    return () => observer.disconnect();
  }, [plot]);

  // Dönem değişince etkin nokta bırakılır (eski indeks yeni seriye ait değildir).
  // biome-ignore lint/correctness/useExhaustiveDependencies: yalnızca `range` değişimi sıfırlar.
  useEffect(() => setActive(null), [range]);

  const view = model.ranges.find((r) => r.key === range) ?? model.ranges.at(-1);
  if (!view) return null;

  const height = heightFor(width);
  const innerW = width - MARGIN.left - MARGIN.right;
  const innerH = height - MARGIN.top - MARGIN.bottom;
  const pts = model.points.slice(view.from);
  const xOf = (day: number) =>
    MARGIN.left + ((day - view.x.min) / (view.x.max - view.x.min)) * innerW;
  const yOf = (minor: number) =>
    MARGIN.top + innerH - ((minor - view.y.min) / (view.y.max - view.y.min)) * innerH;

  const segments: { d: string; dashed: boolean }[] = [];
  if (view.drawLine) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      if (!a || !b) continue;
      segments.push({
        d: `M${xOf(a.day).toFixed(1)},${yOf(a.priceMinor).toFixed(1)} L${xOf(b.day).toFixed(1)},${yOf(b.priceMinor).toFixed(1)}`,
        dashed: view.gapEnds.includes(view.from + i),
      });
    }
  }

  const showAllDots = pts.length <= MAX_DOTS;
  const activePoint = active !== null ? (pts[active] ?? null) : null;

  function nearestIndex(clientX: number, rect: DOMRect): number {
    const px = clientX - rect.left;
    let best = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    pts.forEach((p, i) => {
      const dist = Math.abs(xOf(p.day) - px);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    });
    return best;
  }

  function onPointer(event: PointerEvent<HTMLDivElement>) {
    if (pts.length === 0) return;
    setActive(nearestIndex(event.clientX, event.currentTarget.getBoundingClientRect()));
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (pts.length === 0) return;
    const cur = active ?? pts.length - 1;
    let next: number | null = null;
    if (event.key === "ArrowLeft") next = Math.max(0, cur - 1);
    else if (event.key === "ArrowRight") next = Math.min(pts.length - 1, cur + 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = pts.length - 1;
    else if (event.key === "Escape") {
      setActive(null);
      return;
    }
    if (next === null) return;
    event.preventDefault();
    setActive(next);
  }

  const readout = activePoint ? `${activePoint.dateText}: ${activePoint.priceText}` : "";

  // Tooltip kutusu grafiğin dışına taşmaz.
  const tipLeft = activePoint ? Math.min(Math.max(xOf(activePoint.day), 70), width - 70) : 0;
  const tipTop = activePoint ? yOf(activePoint.priceMinor) : 0;

  return (
    <div className={styles.history}>
      {model.showRanges ? (
        // biome-ignore lint/a11y/useSemanticElements: düğme grubu; fieldset görünümü gereksiz.
        <div className={styles.rangeBar} role="group" aria-label="Dönem">
          {model.ranges.map((r) => (
            <button
              key={r.key}
              type="button"
              className={
                r.key === range ? `${styles.rangeBtn} ${styles.rangeActive}` : styles.rangeBtn
              }
              aria-pressed={r.key === range}
              onClick={() => setRange(r.key)}
            >
              <span data-reserve-label={r.label}>{r.label}</span>
            </button>
          ))}
        </div>
      ) : null}

      {view.sparse ? (
        <div className={styles.sparse}>
          {view.sparse.price ? (
            <p className={`${styles.sparsePrice} tabular-nums`}>{view.sparse.price}</p>
          ) : null}
          {view.sparse.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ) : (
        <>
          <dl className={`${styles.stats} tabular-nums`}>
            {view.stats.map((stat) => (
              <div className={styles.stat} key={stat.label}>
                <dt>{stat.label}</dt>
                <dd>
                  {stat.direction ? (
                    <span className={`${styles.change} ${styles[stat.direction]}`}>
                      <span aria-hidden="true">{DIRECTION_GLYPH[stat.direction]}</span> {stat.value}
                    </span>
                  ) : (
                    stat.value
                  )}
                  {stat.note ? <span className={styles.statDate}>{stat.note}</span> : null}
                </dd>
              </div>
            ))}
          </dl>

          {/* biome-ignore lint/a11y/useSemanticElements: grafik alanı odaklanabilir bir "slider" benzeri görünümdür; ok tuşlarıyla gözlem gezilir. */}
          <div
            ref={setPlot}
            className={styles.plot}
            // Dikey kaydırma sayfada kalır, yatay sürükleme gözlemi seçer.
            style={{ height }}
            tabIndex={pts.length > 0 ? 0 : -1}
            role="group"
            aria-label={view.ariaLabel}
            aria-describedby={readoutId}
            onPointerDown={onPointer}
            onPointerMove={onPointer}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") setActive(null);
            }}
            onKeyDown={onKeyDown}
            onBlur={() => setActive(null)}
          >
            <svg className={styles.svg} width={width} height={height} aria-hidden="true">
              {/* y ızgarası + etiketleri */}
              {view.y.ticks.map((tick) => (
                <g key={tick.value}>
                  <line
                    className={styles.grid}
                    x1={MARGIN.left}
                    x2={width - MARGIN.right}
                    y1={yOf(tick.value)}
                    y2={yOf(tick.value)}
                  />
                  <text
                    className={styles.axisText}
                    x={MARGIN.left - 8}
                    y={yOf(tick.value)}
                    textAnchor="end"
                    dominantBaseline="middle"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}
              {view.x.ticks.map((tick, i) => (
                <text
                  key={tick.day}
                  className={styles.axisText}
                  x={xOf(tick.day)}
                  y={height - 8}
                  textAnchor={i === 0 ? "start" : i === view.x.ticks.length - 1 ? "end" : "middle"}
                >
                  {tick.label}
                </text>
              ))}

              {/* Kayıt olmayan başlangıç dönemi */}
              {view.noDataUntilDay !== null ? (
                <g>
                  <rect
                    className={styles.noData}
                    x={MARGIN.left}
                    y={MARGIN.top}
                    width={Math.max(0, xOf(view.noDataUntilDay) - MARGIN.left)}
                    height={innerH}
                  />
                  <text className={styles.noDataText} x={MARGIN.left + 6} y={MARGIN.top + 14}>
                    Kayıt yok
                  </text>
                </g>
              ) : null}

              {segments.map((s) => (
                <path key={s.d} className={s.dashed ? styles.lineGap : styles.line} d={s.d} />
              ))}

              {activePoint ? (
                <line
                  className={styles.cursor}
                  x1={xOf(activePoint.day)}
                  x2={xOf(activePoint.day)}
                  y1={MARGIN.top}
                  y2={MARGIN.top + innerH}
                />
              ) : null}

              {pts.map((p, i) => {
                const isMin = view.minIndex === view.from + i;
                const isMax = view.maxIndex === view.from + i;
                if (!showAllDots && !isMin && !isMax && i !== active) return null;
                return (
                  <g key={p.date}>
                    {isMin || isMax ? (
                      <circle
                        className={isMin ? styles.ringMin : styles.ringMax}
                        cx={xOf(p.day)}
                        cy={yOf(p.priceMinor)}
                        r={7}
                      />
                    ) : null}
                    <circle
                      className={i === active ? styles.dotActive : styles.dot}
                      cx={xOf(p.day)}
                      cy={yOf(p.priceMinor)}
                      r={i === active ? 5 : 3.5}
                    />
                  </g>
                );
              })}
            </svg>

            {activePoint ? (
              <div
                className={`${styles.tooltip} tabular-nums`}
                style={{ left: tipLeft, top: tipTop }}
              >
                <strong>{activePoint.priceText}</strong>
                <span>{activePoint.dateText}</span>
              </div>
            ) : null}
          </div>

          <p id={readoutId} className={styles.readout} aria-live="polite">
            {readout || "Noktaya dokunarak ya da ok tuşlarıyla tarih ve fiyatı görebilirsin."}
          </p>

          {view.minIndex !== null ? (
            <p className={styles.legend}>
              <span className={styles.keyMin} aria-hidden="true" /> En düşük gözlem
              <span className={styles.keyMax} aria-hidden="true" /> En yüksek gözlem
            </p>
          ) : null}
        </>
      )}

      <ul className={styles.notes}>
        {view.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </div>
  );
}
