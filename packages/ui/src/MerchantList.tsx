import styles from "./MerchantList.module.css";
import { VisuallyHidden } from "./VisuallyHidden.tsx";

export interface MerchantOfferRow {
  offerId: number;
  merchantName: string;
  totalLabel: string;
  shippingLabel: string;
  inStock: boolean;
  /**
   * Kaynak stok bildirmedi (karar 0130): `inStock` false olsa da "stokta yok" yazilmaz,
   * `unknownStockLabel` gosterilir.
   */
  stockUnknown?: boolean;
  exitHref: string;
  exitLabel: string;
  /**
   * Ayni teklif birden fazla varyantla listelenebilir (0033); verilmezse
   * `offerId` anahtar olur.
   */
  rowKey?: string;
  /** Satirin sattigi ticari varyant ("100 ml", "42"). */
  variantLabel?: string;
  /** Tamamlayici bilgi (orn. birim fiyat); gercek fiyatin yerine gecmez. */
  note?: string;
  /** Vurgulanan teklife göre toplam farkı ("+618 TL"); verilmezse hücre boş kalır. */
  differenceLabel?: string;
}

export interface MerchantListProps {
  offers: readonly MerchantOfferRow[];
  /** docs/copy.md `product.out_of_stock`: "Şu an stokta yok". */
  outOfStockLabel: string;
  /** Verilirse stoktaki satirda gosterilir ("Stokta"). */
  inStockLabel?: string;
  /** docs/copy.md `product.stock_unknown`: stok bilinmeyen satirda (karar 0130). */
  unknownStockLabel?: string;
  /**
   * Verilirse bir satir bu etiketle isaretlenir ("En uygun fiyat"):
   * `bestOfferId` verilmisse o teklif, verilmemisse ilk satir (siralama
   * `compareMerchants()`'tan, kargo dahil toplama gore).
   */
  bestOfferLabel?: string;
  /** Isaretlenecek teklif (orn. stokta olan en uygun teklif). */
  bestOfferId?: number | string;
  /**
   * Verilirse 768px'ten itibaren satırlar bu başlıklarla tablo gibi hizalanır (karar 0395). Başlık
   * satırı yalnız görseldir: fark hücresi ekran okuyucuda kendi adıyla okunur.
   */
  columns?: { merchant: string; detail: string; difference: string; total: string };
  /** Liste icin erisilebilir ad (ör. bolum basliginin id'si). */
  "aria-labelledby"?: string;
}

/**
 * docs/pages.md "Mağaza listesi": fiyat, kargo dahil toplam, stok, çıkış
 * düğmesi. Sıralama zaten `compareMerchants()`'ta (C2) kargo dahil toplama
 * göre yapılıyor - burada yeniden sıralanmaz. Mağaza logosu yok (design.md
 * "Karara bağlanacaklar" - repo genelinde henüz çözülmemiş).
 *
 * Satir mobilde alt alta (ad + toplam, meta, fark, tam genislik cikis); 640px'ten
 * itibaren cikis saga gecer; `columns` verilirse 768px'ten itibaren tablo hizasi.
 */
export function MerchantList({
  offers,
  outOfStockLabel,
  inStockLabel,
  unknownStockLabel,
  bestOfferLabel,
  bestOfferId,
  columns,
  "aria-labelledby": labelledBy,
}: MerchantListProps) {
  return (
    <div className={columns ? styles.table : undefined}>
      {columns ? (
        <div className={styles.head} aria-hidden="true">
          <span>{columns.merchant}</span>
          <span>{columns.detail}</span>
          <span>{columns.difference}</span>
          <span className={styles.headTotal}>{columns.total}</span>
          <span />
        </div>
      ) : null}
      {/* biome-ignore lint/a11y/noRedundantRoles: list-style: none WebKit/VoiceOver'da liste rolunu dusurur. */}
      <ul className={styles.list} role="list" aria-labelledby={labelledBy}>
        {offers.map((offer, index) => {
          const isBest =
            bestOfferLabel !== undefined &&
            (bestOfferId !== undefined ? offer.offerId === bestOfferId : index === 0);
          return (
            <li
              key={offer.rowKey ?? offer.offerId}
              className={isBest && columns ? `${styles.row} ${styles.bestRow}` : styles.row}
            >
              <span className={styles.merchantName}>
                {offer.merchantName}
                {offer.variantLabel ? ` · ${offer.variantLabel}` : null}
              </span>
              <span className={styles.meta}>
                <span>{offer.shippingLabel}</span>
                {offer.stockUnknown ? (
                  unknownStockLabel ? (
                    <span className={styles.stockUnknown}>{unknownStockLabel}</span>
                  ) : null
                ) : offer.inStock ? (
                  inStockLabel ? (
                    <span className={styles.inStock}>{inStockLabel}</span>
                  ) : null
                ) : (
                  <span className={styles.outOfStock}>{outOfStockLabel}</span>
                )}
                {offer.note ? <span>{offer.note}</span> : null}
              </span>
              <span className={styles.difference}>
                {isBest ? (
                  <span className={styles.best}>{bestOfferLabel}</span>
                ) : offer.differenceLabel ? (
                  <>
                    {columns ? <VisuallyHidden>{`${columns.difference}: `}</VisuallyHidden> : null}
                    <span className="tabular-nums">{offer.differenceLabel}</span>
                  </>
                ) : null}
              </span>
              <span className={`${styles.total} tabular-nums`}>{offer.totalLabel}</span>
              {/* attribution: CLAUDE.md kural 8 - dogrudan offer.url'e degil, /git uzerinden. */}
              <a
                href={offer.exitHref}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.exit}
              >
                {offer.exitLabel}
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
