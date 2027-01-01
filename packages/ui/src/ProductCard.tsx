import type { ReactNode } from "react";
import { cardBrand } from "./card-brand.ts";
import { formatStartingPrice, formatTRY } from "./format.ts";
import styles from "./ProductCard.module.css";
import { ProductImage } from "./ProductImage.tsx";

/**
 * Kart gorselinin ekrandaki genisligi (`sizes`, karar 0166). Degerler `/ara`
 * izgarasinin (`apps/web/app/lib/search/search.module.css` .grid: 2/3/4/5 sutun, 640/1024/1440) VE kartin
 * `.media` ic boslugunun (2 x 12px) + kenarlik (2px) gercek olcumlerinden gelir
 * (tarayici olcumu: 360->132, 390->147, 768->203, 1024->202, 1280->266, 1440->217 px).
 * Izgara ya da kart boslugu degisirse burasi guncellenir; yanlis (buyuk) deger
 * yalnizca gereksiz buyuk dosya indirtir, bulaniklik uretmez.
 */
export const PRODUCT_GRID_IMAGE_SIZES =
  "(min-width: 1440px) 217px, (min-width: 1344px) 282px, (min-width: 1024px) calc((100vw - 216px) / 4), (min-width: 640px) calc((100vw - 158px) / 3), calc(50vw - 48px)";

export interface ProductCardProps {
  href: string;
  title: string;
  imageUrl: string | null;
  /** Kurus cinsinden, docs/schema.sql: para asla float degil. */
  minPrice: number | null;
  /**
   * 0037: `minPrice` varyantlar arasi baslangic fiyatiysa true
   * ("670 TL'den başlayan"); tek ticari varyantli urunde verilmez.
   */
  priceFrom?: boolean;
  /** Verilmezse magaza sayisi satiri cizilmez (orn. `/firsatlar`, alternatifler). */
  offerCount?: number;
  /**
   * docs/copy.md `search.offer_count` vb. cagiran taraf saglar - burada sabit
   * metin yok. Verilmezse veya bos metin donerse meta satiri hic cizilmez
   * (orn. `AlternativeProduct`'ta magaza sayisi yok).
   */
  offerCountLabel?: (count: number) => string;
  /** Marka adi - yalnizca veride gercekten varsa (`SearchResultItem.brandName`). */
  brand?: string | null;
  /** Varsayilan "lazy". Yalnizca ilk ekranda gorunen kart icin "eager". */
  imageLoading?: "lazy" | "eager";
  /**
   * Istege bagli kart ustu eylem (orn. `/kaydettiklerim` kaydi kaldirma
   * dugmesi), gorselin sag ust kosesinde. Baglantinin ICINDE degil, kardes
   * ogedir (etkilesimli oge ic ice gecmez); tiklamasi gezinme yapmaz.
   * Verilmezse isaretleme degismez.
   */
  action?: ReactNode;
  /**
   * Istege bagli ikincil eylem (yalniz `quiet`, karar 0399): marka satirinin saginda durur
   * (orn. sohbet "Ürün işlemleri"). Baglantinin kardesidir.
   */
  menu?: ReactNode;
  /**
   * Fiyat yoksa ("—" yerine) gosterilecek durum etiketi; ör. internet
   * sonucunda dogrulanamayan fiyat icin "Fiyat mağazada". Fiyat varsa kullanilmaz.
   */
  priceLabel?: string;
  /** Kaynak/dogrulama rozeti (ör. "İnternetten"); verilmezse cizilmez. */
  sourceLabel?: string;
  /** Dis magaza baglantisi: yeni sekmede, izleme/yonlendirici bilgisi olmadan acilir. */
  external?: boolean;
  /** Gorsel yoksa bos kare alan ayirma; kompakt (yalnizca metin) kart cizer. */
  compactWithoutImage?: boolean;
  /** Gorselin ekrandaki genisligi (`sizes`); kartin icinde durdugu izgaraya gore. Varsayilan: `/ara` izgarasi. */
  imageSizes?: string;
  /** AliExpress CDN varyantlari (karar 0167); sunucuda bayraktan okunup verilir, varsayilan kapali. */
  aliexpressVariants?: boolean;
  /**
   * Akilli urun gorseli (karar 0254): gorsel kutusu `data-smart-media` ile isaretlenir;
   * masonry izgarasi (istemci) yuklenen gorselin gercek oranini ve (analiz mumkunse)
   * urun sinirina gore kontrollu kirpmayi uygular. Izgara disinda etkisizdir.
   */
  smartMedia?: boolean;
  /**
   * Sade kart (karar 0274, 0399): kenarliksiz govde, belirgin fiyat; ortak kart standardi ve VARSAYILAN.
   * `false` yalniz henuz tasinmamis eski yuzeylerin gecici cikisidir; yeni kullanim eklenmez
   * (`product-card-standard.test.ts` listeyi sabitler), liste bosalinca eski duzen silinir.
   */
  quiet?: boolean;
  /**
   * Kisa gosterim basligi (karar 0282, yalniz `quiet`): kartta en cok iki satir gorunur, tam baslik
   * `title` ozniteligi (tooltip) ve urun sayfasinda kalir. Verilmezse `title` kullanilir.
   */
  displayTitle?: string;
  /**
   * Saticinin veri kaynagi dogrulanmis mi (karar 0282, yalniz `quiet`). Yalnizca KATALOGDA dogrulanmis
   * kaynak icin true verilir; internet sonucu ya da dogrulanamayan kaynak icin verilmez. Rozet
   * kalite garantisi degil, veri kaynaginin dogrulandigini soyler.
   */
  sellerVerified?: boolean;
  /** Rozet tooltip ve ekran okuyucu metni; `sellerVerified` ile birlikte verilmezse rozet cizilmez. */
  sellerVerifiedLabel?: string;
  /**
   * Gorselin sol ustunde marka limonu kapsul (karar 0306, sohbet onerileri). Metin cagirandan
   * gelir; kart oneri uretmez.
   */
  badge?: string;
}

/**
 * docs/pages.md "Ürün kartı": foto, başlık, fiyat, mağaza sayısı. Kartin
 * tamami tek bir baglantidir; gorsel dekoratiftir (`alt=""`) cunku ayni
 * bilgiyi baglanti metnindeki baslik zaten tasir - ekran okuyucu basligi iki
 * kez okumaz. Kirik gorselde `alt=""` tarayiciya hicbir sey cizdirmez, ayrilmis
 * kare alan `--surface` zemini olarak kalir.
 */
export function ProductCard({
  href,
  title,
  imageUrl,
  minPrice,
  priceFrom = false,
  offerCount,
  offerCountLabel,
  brand,
  imageLoading = "lazy",
  action,
  menu,
  priceLabel,
  sourceLabel,
  external = false,
  compactWithoutImage = false,
  imageSizes = PRODUCT_GRID_IMAGE_SIZES,
  aliexpressVariants = false,
  smartMedia = false,
  quiet = true,
  displayTitle,
  sellerVerified = false,
  sellerVerifiedLabel,
  badge,
}: ProductCardProps) {
  const metaLabel = offerCount !== undefined && offerCountLabel ? offerCountLabel(offerCount) : "";

  const brandName = cardBrand(brand);
  const hasMenu = quiet && Boolean(menu);
  /* Marka yoksa bos satir acilmaz: menu adin ilk satirinin sagina yerlesir (karar 0399). */
  const brandless = hasMenu && !brandName;

  const card = (
    <a
      href={href}
      className={quiet ? `${styles.card} ${styles.quiet}` : styles.card}
      data-product-card={quiet ? "quiet" : "legacy"}
      {...(external ? { target: "_blank", rel: "nofollow noopener noreferrer sponsored" } : {})}
    >
      {imageUrl || !compactWithoutImage ? (
        <span className={styles.media} {...(smartMedia ? { "data-smart-media": "" } : {})}>
          {imageUrl ? (
            // design.md "Kutu modeli": fotograf kartin icinde kalir (contain) -
            // DiscoveryCard ve urun sayfasiyla ayni cerceve; kirik gorselde
            // ProductImage'in --surface yedegi.
            <ProductImage
              src={imageUrl}
              alt=""
              fit="contain"
              loading={imageLoading}
              sizes={imageSizes}
              aliexpress={aliexpressVariants}
              className={styles.image}
              {...(external ? { referrerPolicy: "no-referrer" as const } : {})}
            />
          ) : null}
          {badge ? <span className={styles.badge}>{badge}</span> : null}
        </span>
      ) : null}
      <span className={styles.body}>
        {quiet ? (
          <>
            {brandName ? (
              <span className={styles.brandRow} data-menu={hasMenu ? "" : undefined}>
                <span className={styles.quietBrand}>{brandName}</span>
              </span>
            ) : null}
            <span
              className={styles.title}
              data-card-title=""
              data-menu={brandless ? "" : undefined}
              title={displayTitle && displayTitle !== title ? title : undefined}
            >
              {displayTitle ?? title}
            </span>
          </>
        ) : (
          <>
            {sourceLabel ? <span className={styles.source}>{sourceLabel}</span> : null}
            {brand ? <span className={styles.brand}>{brand}</span> : null}
            <span className={styles.title} data-card-title="">
              {title}
            </span>
          </>
        )}
        <span className={styles.price} data-card-price="">
          {minPrice === null
            ? (priceLabel ?? "—")
            : priceFrom
              ? formatStartingPrice(minPrice)
              : formatTRY(minPrice)}
        </span>
        {!quiet && metaLabel ? <span className={styles.meta}>{metaLabel}</span> : null}
        {quiet && (sourceLabel || metaLabel) ? (
          <span className={styles.seller}>
            <span className={styles.sellerName}>{sourceLabel ?? metaLabel}</span>
            {sellerVerified && sellerVerifiedLabel ? (
              <span
                className={styles.verified}
                role="img"
                aria-label={sellerVerifiedLabel}
                title={sellerVerifiedLabel}
              >
                <svg
                  viewBox="0 0 16 16"
                  width="14"
                  height="14"
                  aria-hidden="true"
                  focusable="false"
                >
                  <circle cx="8" cy="8" r="8" fill="currentColor" />
                  <path
                    d="M4.6 8.2l2.3 2.3 4.5-4.7"
                    fill="none"
                    stroke="var(--surface-raised)"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
    </a>
  );

  if (!action && !hasMenu) return card;
  return (
    <div
      className={hasMenu ? `${styles.withAction} ${styles.withMenu}` : styles.withAction}
      data-brandless={brandless ? "" : undefined}
    >
      {card}
      {hasMenu ? (
        <div className={styles.menu} data-card-action="">
          {menu}
        </div>
      ) : null}
      {action ? (
        <div className={styles.action} data-card-action="">
          {action}
        </div>
      ) : null}
    </div>
  );
}
