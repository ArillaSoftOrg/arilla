import type { ReactNode } from "react";
import styles from "./admin.module.css";
import { formatCount } from "./format.ts";

const WIDTH = 100;
const HEIGHT = 40;

/** Değerleri çizim alanının noktalarına çevirir; tek değer ortada durur. */
export function chartPoints(values: readonly number[], max: number): string {
  if (values.length === 0) return "";
  const step = values.length > 1 ? WIDTH / (values.length - 1) : 0;
  return values
    .map((value, index) => {
      const x = values.length > 1 ? index * step : WIDTH / 2;
      const y = HEIGHT - (max > 0 ? (value / max) * HEIGHT : 0);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");
}

/** Eksen tepesi: yarısı da tam sayı olan en yakın yuvarlak değer. */
export function niceCeil(value: number): number {
  const target = Math.max(2, value);
  const scale = 10 ** Math.floor(Math.log10(target));
  const steps = scale >= 10 ? [1, 2, 4, 5, 6, 8, 10] : [1, 2, 4, 6, 8, 10];
  return (steps.find((step) => step * scale >= target) ?? 10) * scale;
}

function Plot({ max, children }: { max: number; children: ReactNode }) {
  return (
    <div className={styles.chartPlot}>
      <div className={styles.chartTicks} aria-hidden="true">
        <span>{formatCount(max)}</span>
        <span>{formatCount(max / 2)}</span>
        <span>0</span>
      </div>
      <div className={styles.chartFrame}>{children}</div>
    </div>
  );
}

/**
 * Yönetim çizgi grafiği: sunucuda SVG, istemci betiği ve bağımlılık yok. Görsel
 * özet `label`'da; tam değerler `children` ile verilen açılır tabloda (renk tek
 * başına bilgi taşımaz).
 */
export function LineChart({
  label,
  values,
  previous,
  axis,
  legend,
  children,
}: {
  label: string;
  values: readonly number[];
  /** Karşılaştırma dönemi; yoksa çizilmez. */
  previous?: readonly number[];
  axis: readonly string[];
  legend?: ReactNode;
  /** Açılır "Veri tablosu" içeriği. */
  children: ReactNode;
}) {
  const max = niceCeil(Math.max(0, ...values, ...(previous ?? [])));
  const line = chartPoints(values, max);
  const area = line ? `0,${HEIGHT} ${line} ${WIDTH},${HEIGHT}` : "";
  const previousLine = previous ? chartPoints(previous, max) : "";

  return (
    <figure className={styles.chart}>
      <Plot max={max}>
        <svg
          className={styles.chartSvg}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={label}
        >
          {[0, 0.5].map((ratio) => (
            <line
              key={ratio}
              className={styles.chartGridLine}
              x1={0}
              x2={WIDTH}
              y1={HEIGHT * ratio}
              y2={HEIGHT * ratio}
            />
          ))}
          {area ? <polygon className={styles.chartArea} points={area} /> : null}
          {previousLine ? (
            <polyline className={styles.chartPrevious} points={previousLine} />
          ) : null}
          {line ? <polyline className={styles.chartLine} points={line} /> : null}
        </svg>
      </Plot>
      {axis.length > 0 ? (
        <div className={styles.chartAxis} aria-hidden="true">
          {axis.map((text, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: sabit sıralı 2-3 eksen etiketi.
            <span key={index}>{text}</span>
          ))}
        </div>
      ) : null}
      {legend}
      <details className={styles.dataDetails}>
        <summary className={styles.dataSummary}>Veri tablosu</summary>
        {children}
      </details>
    </figure>
  );
}

/**
 * Günlük sayılar için sütun grafiği (karar 0419): seyrek veride çizgiden daha okunur. Sunucuda
 * SVG; tam değerler `children` ile verilen açılır tabloda.
 */
export function BarChart({
  label,
  values,
  axis,
  children,
}: {
  label: string;
  values: readonly number[];
  axis: readonly string[];
  children: ReactNode;
}) {
  const max = niceCeil(Math.max(0, ...values));
  const slot = WIDTH / Math.max(1, values.length);
  return (
    <figure className={styles.chart}>
      <Plot max={max}>
        <svg
          className={styles.chartSvg}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={label}
        >
          {[0, 0.5].map((ratio) => (
            <line
              key={ratio}
              className={styles.chartGridLine}
              x1={0}
              x2={WIDTH}
              y1={HEIGHT * ratio}
              y2={HEIGHT * ratio}
            />
          ))}
          {values.map((value, index) => {
            // Sıfır olmayan en küçük değer de görünür kalır.
            const height = value > 0 ? Math.max(0.6, (value / max) * HEIGHT) : 0;
            return (
              <rect
                // biome-ignore lint/suspicious/noArrayIndexKey: sabit sıralı gün dizisi.
                key={index}
                className={styles.chartBar}
                x={index * slot + slot * 0.15}
                y={HEIGHT - height}
                width={slot * 0.7}
                height={height}
              />
            );
          })}
        </svg>
      </Plot>
      <div className={styles.chartAxis} aria-hidden="true">
        {axis.map((text, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: sabit sıralı 2-3 eksen etiketi.
          <span key={index}>{text}</span>
        ))}
      </div>
      <details className={styles.dataDetails}>
        <summary className={styles.dataSummary}>Veri tablosu</summary>
        {children}
      </details>
    </figure>
  );
}

/** `today` ile biten `days` gün; satırı olmayan gün 0'dır (tam sayım toplamları için). */
export function fillDays(
  rows: readonly { day: string; value: number }[],
  days: number,
  today: string,
): { day: string; value: number }[] {
  const byDay = new Map(rows.map((row) => [row.day, row.value]));
  const end = Date.parse(`${today}T00:00:00Z`);
  for (let i = 0; i < days; i += 1) {
    const day = new Date(end - i * 86_400_000).toISOString().slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, 0);
  }
  return [...byDay]
    .map(([day, value]) => ({ day, value }))
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** Günlük sayılar: 24 saatlik ya da boş aralıkta yalnız tablo, aksi hâlde sütun grafiği + tablo. */
export function DayBars({
  label,
  rows,
  days,
  today,
  children,
}: {
  label: string;
  rows: readonly { day: string; value: number }[];
  days: number;
  today: string;
  children: ReactNode;
}) {
  if (days < 2 || rows.length === 0) return <>{children}</>;
  const series = fillDays(rows, days, today);
  return (
    <BarChart
      label={label}
      values={series.map((row) => row.value)}
      axis={[series[0]?.day ?? "", series.at(-1)?.day ?? ""]}
    >
      {children}
    </BarChart>
  );
}
