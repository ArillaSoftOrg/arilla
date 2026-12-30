import { trendProductCountLabel } from "./trend-copy.ts";
import styles from "./trend-meta.module.css";

/**
 * Koleksiyon bilgi satiri: basligin ALTINDA "kategori · urun sayisi". Kategori yoksa (etiket
 * uretilmez) yalniz urun sayisi gorunur. Yer yetmezse urun sayisi BUTUN olarak alt satira gecer ve
 * ayirici nokta gorunmez (`trend-meta.module.css`). Liste kartlari, ilgili koleksiyonlar ve detay
 * hero'su ayni parcayi kullanir; yazi boyutu ustten `--meta-size` ile gelir.
 */
export function TrendMeta({
  category,
  productCount,
  className,
}: {
  /** Ana kategori / tema etiketi (DB; `trendEyebrow`); yoksa null. */
  category: string | null;
  productCount: number;
  className?: string;
}) {
  return (
    <p className={className ? `${styles.meta} ${className}` : styles.meta}>
      {category ? <span className={styles.category}>{category}</span> : null}
      <span className={styles.count}>{trendProductCountLabel(productCount)}</span>
    </p>
  );
}
