import type { TrafficSeriesPoint } from "@arilla/core";
import styles from "../admin.module.css";
import { LineChart } from "../admin-chart.tsx";
import { DataTable } from "../admin-ui.tsx";
import { formatCount, trafficBucketLabel } from "../format.ts";

export type TrafficMeasure = "users" | "sessions" | "pageViews";

export const MEASURE_LABELS: Record<TrafficMeasure, string> = {
  users: "Kullanıcı",
  sessions: "Oturum",
  pageViews: "Sayfa görüntüleme",
};

/**
 * Trafik eğrisi (karar 0087): sunucuda SVG, istemci betiği ve bağımlılık
 * yok. Seçili dönem alan + çizgi, önceki dönem kesikli. Görsel özet
 * `aria-label`'da; tam değerler aşağıdaki açılır tabloda (renk ya da
 * çizgi tek başına bilgi taşımaz).
 */
export function TrafficChart({
  series,
  measure,
  granularity,
}: {
  series: readonly TrafficSeriesPoint[];
  measure: TrafficMeasure;
  granularity: string;
}) {
  const current = series.map((point) => point.current[measure]);
  const hasPrevious = series.some((point) => point.previous);
  const previous = series.map((point) => point.previous?.[measure] ?? 0);
  const total = current.reduce((sum, value) => sum + value, 0);
  const first = series[0];
  const last = series[series.length - 1];
  const middle = series[Math.floor(series.length / 2)];
  const label = `${MEASURE_LABELS[measure]} eğrisi: ${series.length} dönem, toplam ${formatCount(total)}, en yüksek ${formatCount(Math.max(0, ...current))}.`;

  const axis =
    first && last
      ? [first, ...(middle && series.length > 2 ? [middle] : []), last].map((point) =>
          trafficBucketLabel(point.key, granularity),
        )
      : [];

  return (
    <LineChart
      label={label}
      values={current}
      previous={hasPrevious ? previous : undefined}
      axis={axis}
      legend={
        <figcaption className={styles.chartLegend}>
          <span className={styles.legendItem}>
            <span className={styles.legendCurrent} aria-hidden="true" />
            Seçili dönem
          </span>
          {hasPrevious ? (
            <span className={styles.legendItem}>
              <span className={styles.legendPrevious} aria-hidden="true" />
              Önceki dönem (aynı uzunluk)
            </span>
          ) : null}
        </figcaption>
      }
    >
      <DataTable<TrafficSeriesPoint>
        label={`${MEASURE_LABELS[measure]}, döneme göre`}
        rows={series}
        rowKey={(point) => point.key}
        columns={[
          {
            key: "bucket",
            header: "Dönem",
            cell: (point) => trafficBucketLabel(point.key, granularity),
          },
          {
            key: "current",
            header: MEASURE_LABELS[measure],
            numeric: true,
            cell: (point) => formatCount(point.current[measure]),
          },
          {
            key: "previous",
            header: "Önceki dönem",
            numeric: true,
            cell: (point) => (point.previous ? formatCount(point.previous[measure]) : "—"),
          },
        ]}
      />
    </LineChart>
  );
}

/** Dağılım hücresi: değer + oranın çubuğu (en büyük satıra göre). */
export function BarValue({ value, max }: { value: number; max: number }) {
  const width = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <span className={styles.barCell}>
      <span>{formatCount(value)}</span>
      <span className={styles.barTrack} aria-hidden="true">
        <span className={styles.barFill} style={{ width: `${width}%` }} />
      </span>
    </span>
  );
}
