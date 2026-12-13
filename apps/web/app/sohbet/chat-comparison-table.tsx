import type { ReactNode } from "react";
import styles from "./chat-product-tools.module.css";

/** Karşılaştırma tablosu: modal panel ve sohbet içi karşılaştırma aynı tabloyu kullanır. */
export function ComparisonTable({
  caption,
  columns,
  rows,
  compact = false,
}: {
  caption?: string;
  columns: readonly { key: number; header: ReactNode }[];
  rows: readonly { label: string; cells: readonly string[] }[];
  /** Sohbet içi: dar sütunlar. */
  compact?: boolean;
}) {
  return (
    <section className={styles.comparisonScroll} aria-label="Ürün karşılaştırma tablosu">
      <table
        className={compact ? `${styles.comparison} ${styles.comparisonCompact}` : styles.comparison}
      >
        {caption ? <caption>{caption}</caption> : null}
        <thead>
          <tr>
            <th scope="col">Ürün</th>
            {columns.map((column) => (
              <th scope="col" key={column.key}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              {columns.map((column, index) => (
                <td key={column.key}>{row.cells[index]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
