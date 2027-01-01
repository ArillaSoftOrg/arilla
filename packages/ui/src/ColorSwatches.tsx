import { useId } from "react";
import styles from "./ColorSwatches.module.css";
import { ProductImage } from "./ProductImage.tsx";
import { VisuallyHidden } from "./VisuallyHidden.tsx";

export interface ColorSwatchOption {
  href: string;
  /** Katalogdaki renk adi; bilinmiyorsa null (uydurulmaz). */
  color: string | null;
  imageUrl: string | null;
}

export interface ColorSwatchesProps {
  variants: readonly ColorSwatchOption[];
  /** docs/copy.md `product.colors`: "Renk". */
  label: string;
  /** Sayfadaki ürünün rengi: listede seçili durur, bağlantı değildir. Ad bilinmiyorsa null. */
  current?: { color: string | null; imageUrl: string | null };
  /** Etiketin ogesi; varsayilan `p`. Sayfa bolum basligi olarak `h2`/`h3` secebilir. */
  labelAs?: "p" | "h2" | "h3";
}

function SwatchFace({ color, imageUrl }: { color: string | null; imageUrl: string | null }) {
  return (
    <>
      <span className={styles.swatch}>
        {imageUrl ? (
          // Kirik gorselde ProductImage'in ortak yer tutucusu cizilir.
          <ProductImage src={imageUrl} alt="" fit="contain" className={styles.image} />
        ) : null}
      </span>
      {color ? <span className={styles.name}>{color}</span> : null}
    </>
  );
}

/** docs/pages.md "Renkler": model_key eşleşmesi varsa. */
export function ColorSwatches({
  variants,
  label,
  current,
  labelAs: LabelTag = "p",
}: ColorSwatchesProps) {
  const labelId = useId();
  if (variants.length === 0) return null;
  return (
    <div className={styles.group}>
      <LabelTag id={labelId} className={styles.label}>
        {label}
        {current?.color ? (
          <span aria-hidden="true" className={styles.current}>
            {current.color}
          </span>
        ) : null}
      </LabelTag>
      {/* biome-ignore lint/a11y/noRedundantRoles: list-style: none WebKit/VoiceOver'da liste rolunu dusurur. */}
      <ul className={styles.list} role="list" aria-labelledby={labelId}>
        {current ? (
          <li>
            <span className={`${styles.option} ${styles.selected}`} aria-current="true">
              <SwatchFace color={current.color} imageUrl={current.imageUrl} />
              <VisuallyHidden>seçili renk</VisuallyHidden>
            </span>
          </li>
        ) : null}
        {variants.map((variant) => (
          <li key={variant.href}>
            <a href={variant.href} className={styles.option} aria-label={variant.color || label}>
              <SwatchFace color={variant.color} imageUrl={variant.imageUrl} />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
