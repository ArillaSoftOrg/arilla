import { BarChart, LineChart } from "../admin-chart.tsx";
import { DataTable } from "../admin-ui.tsx";
import { formatCount } from "../format.ts";

export interface ClickPoint {
  label: string;
  clicks: number;
}

/**
 * Tıklama eğrisi: sunucuda SVG, istemci betiği yok (trafik grafiğiyle aynı stil).
 * Görsel özet `aria-label`'da; tam değerler açılır tabloda (renk tek başına
 * bilgi taşımaz).
 */
export function ClicksChart({
  series,
  unitLabel,
  formatLabel,
  valueLabel = "Tıklama",
}: {
  series: readonly ClickPoint[];
  unitLabel: string;
  formatLabel: (label: string) => string;
  /** Sayının adı (tıklama, sayfa görüntüleme...). */
  valueLabel?: string;
}) {
  const values = series.map((point) => point.clicks);
  const total = values.reduce((sum, value) => sum + value, 0);
  const first = series[0];
  const last = series[series.length - 1];
  const label = `${unitLabel} ${valueLabel.toLowerCase()} eğrisi: ${series.length} dönem, toplam ${formatCount(total)}, en yüksek ${formatCount(Math.max(0, ...values))}.`;

  return (
    <LineChart
      label={label}
      values={values}
      axis={first && last ? [formatLabel(first.label), formatLabel(last.label)] : []}
    >
      <DataTable<ClickPoint>
        label={`${unitLabel} bazında ${valueLabel.toLowerCase()}`}
        rows={series}
        rowKey={(point) => point.label}
        columns={[
          { key: "label", header: unitLabel, cell: (point) => formatLabel(point.label) },
          {
            key: "clicks",
            header: valueLabel,
            numeric: true,
            cell: (point) => formatCount(point.clicks),
          },
        ]}
      />
    </LineChart>
  );
}

/** Aynı sayıların sütun biçimi (genel bakış): seyrek günlerde çizgiden daha okunur. */
export function ClicksBars(props: Parameters<typeof ClicksChart>[0]) {
  const { series, unitLabel, formatLabel, valueLabel = "Tıklama" } = props;
  const values = series.map((point) => point.clicks);
  const total = values.reduce((sum, value) => sum + value, 0);
  const first = series[0];
  const middle = series[Math.floor((series.length - 1) / 2)];
  const last = series[series.length - 1];
  return (
    <BarChart
      label={`${unitLabel} bazında ${valueLabel.toLowerCase()}: ${series.length} dönem, toplam ${formatCount(total)}, en yüksek ${formatCount(Math.max(0, ...values))}.`}
      values={values}
      axis={
        first && middle && last
          ? [formatLabel(first.label), formatLabel(middle.label), formatLabel(last.label)]
          : []
      }
    >
      <DataTable<ClickPoint>
        label={`${unitLabel} bazında ${valueLabel.toLowerCase()}`}
        rows={series}
        rowKey={(point) => point.label}
        columns={[
          { key: "label", header: unitLabel, cell: (point) => formatLabel(point.label) },
          {
            key: "clicks",
            header: valueLabel,
            numeric: true,
            cell: (point) => formatCount(point.clicks),
          },
        ]}
      />
    </BarChart>
  );
}
