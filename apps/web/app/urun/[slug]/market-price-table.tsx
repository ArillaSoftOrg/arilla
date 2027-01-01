import { formatHistoryDate, type HistoryObservation } from "@arilla/core/price-history-view";
import styles from "./price-history.module.css";
import { formatMoney } from "./price-history-format.ts";

/** Days on which the lowest price changed, newest first; the oldest day closes the list. */
export function priceChanges(points: readonly HistoryObservation[]) {
  return points
    .map((point, i) => {
      const before = points[i - 1];
      return { ...point, delta: before ? point.priceMinor - before.priceMinor : null };
    })
    .filter((row) => row.delta !== 0)
    .reverse();
}

export function MarketPriceTable({ points }: { points: readonly HistoryObservation[] }) {
  return (
    <details className={styles.marketTable}>
      <summary>Tablo görünümü</summary>
      <div className={styles.marketScroll}>
        <table className="tabular-nums">
          <thead>
            <tr>
              <th scope="col">Tarih</th>
              <th scope="col">En düşük fiyat</th>
              <th scope="col">Fiyat değişimi</th>
            </tr>
          </thead>
          <tbody>
            {priceChanges(points).map((row) => (
              <tr key={row.date}>
                <td>{formatHistoryDate(row.date)}</td>
                <td>{formatMoney(row.priceMinor, "TRY")}</td>
                <td
                  className={row.delta === null ? undefined : styles[row.delta < 0 ? "down" : "up"]}
                >
                  {row.delta === null
                    ? "—"
                    : `${row.delta < 0 ? "▼" : "▲"} ${formatMoney(Math.abs(row.delta), "TRY")}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
