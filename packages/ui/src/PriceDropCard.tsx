import { formatTRY } from "./format.ts";
import styles from "./PriceDropCard.module.css";
import { ProductImage } from "./ProductImage.tsx";

export interface PriceDropCardProps {
  href: string;
  title: string;
  /** Brand and store, already joined; shown on one line. */
  meta: string;
  imageUrl: string | null;
  currency: string;
  /** Minor units of `currency`. */
  currentPrice: number;
  referencePrice: number;
  savings: number;
  dropPercent: number;
  /** Observed prices, oldest first. A line is drawn only for two or more points. */
  spark: readonly number[];
  /** Approximate TL amounts of a foreign price; shown beside it, never instead of it. */
  approxTry?: { currentPrice: number; savings: number } | null;
  /** Position in the list, e.g. 1 of 12. */
  position: number;
  total: number;
  /** Set when the comparison is only with the previous observation. */
  note?: string | undefined;
  savingsLabel: (amount: string) => string;
  aliexpressVariants?: boolean;
}

export function formatMoney(minor: number, currency: string): string {
  if (currency === "TRY") return formatTRY(minor);
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency }).format(minor / 100);
}

const SPARK = { width: 64, height: 24, pad: 3 };

export function Sparkline({ values }: { values: readonly number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const points = values.map((value, index) => ({
    x: SPARK.pad + (index / (values.length - 1)) * (SPARK.width - 2 * SPARK.pad),
    y: SPARK.pad + (1 - (value - min) / span) * (SPARK.height - 2 * SPARK.pad),
  }));
  const last = points[points.length - 1];
  return (
    <svg
      className={styles.spark}
      viewBox={`0 0 ${SPARK.width} ${SPARK.height}`}
      width={SPARK.width}
      height={SPARK.height}
      aria-hidden="true"
      focusable="false"
    >
      <polyline points={points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")} />
      {last ? <circle cx={last.x} cy={last.y} r="2.5" /> : null}
    </svg>
  );
}

export function PriceDropCard(props: PriceDropCardProps) {
  const { currency, approxTry } = props;
  const tier = props.dropPercent >= 40 ? "strong" : props.dropPercent >= 25 ? "mid" : "low";
  const saved = approxTry
    ? `≈ ${formatTRY(approxTry.savings)}`
    : formatMoney(props.savings, currency);
  const number = (value: number) => String(value).padStart(3, "0");
  return (
    <a href={props.href} className={styles.card} data-tier={tier}>
      <span className={styles.top}>
        <span className={styles.position} aria-hidden="true">
          {number(props.position)} / {number(props.total)}
        </span>
        <span className={styles.badge}>↓ %{props.dropPercent}</span>
      </span>
      <span className={styles.media}>
        {props.imageUrl ? (
          <ProductImage
            src={props.imageUrl}
            alt=""
            aspectRatio={1}
            fit="contain"
            sizes="(min-width: 1024px) 200px, 45vw"
            aliexpress={props.aliexpressVariants ?? false}
          />
        ) : null}
      </span>
      <span className={styles.meta}>{props.meta}</span>
      <span className={styles.title}>{props.title}</span>
      <span className={styles.priceBox}>
        <span className={styles.prices}>
          <strong className={styles.price}>{formatMoney(props.currentPrice, currency)}</strong>
          <s className={styles.reference}>{formatMoney(props.referencePrice, currency)}</s>
        </span>
        {approxTry ? (
          <span className={styles.approx}>≈ {formatTRY(approxTry.currentPrice)}</span>
        ) : null}
        <span className={styles.bottom}>
          <span className={styles.savings}>{props.savingsLabel(saved)}</span>
          <Sparkline values={props.spark} />
        </span>
        <span className={styles.note}>{props.note}</span>
      </span>
    </a>
  );
}
