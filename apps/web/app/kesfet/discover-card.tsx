import { type DiscoveryItem, ProductImage } from "@arilla/ui";
import { decodeHtmlEntities } from "./decode-entities.ts";
import styles from "./discover.module.css";

/** Oran bilinmeden önce ayrılan yer (4:5): CLS'i azaltır; yüklenince gerçek oran uygulanır. */
/** Masonry kartinin gercek genisligi: 2/3/4 sutun, 1440 px ustunde 5 sutun ve sabit kap. */
const IMAGE_SIZES =
  "(min-width: 1440px) 243px, (min-width: 1024px) calc((100vw - 112px) / 4), (min-width: 640px) calc((100vw - 82px) / 3), calc((100vw - 50px) / 2)";
const CAROUSEL_IMAGE_SIZES = "(min-width: 1024px) 13rem, (min-width: 640px) 11rem, 42vw";

/**
 * Keşfet kartı (karar 0198, 0254, 0262): görsel kartın ana öğesi; bilgi bloğu
 * görselin ALTINDA (varsayılan, ürünü örtmez). Ürün görselinin altında yeterli gerçek
 * boş alan varsa istemci bloğu görselle örtüştürür (`data-info="hybrid|overlay"`,
 * `use-smart-media.ts`); analiz yoksa ya da başarısızsa kart `separated` kalır.
 * Tüm kart tek bağlantıdır (başlık `<a>` + `::after` kaplaması); odak ve ekran
 * okuyucu için tek durak. Kartın kendisi sunucu bileşeni kalır.
 * Mağaza adı, keşif zamanı vb. veride yok → gösterilmez; yalnızca mevcut
 * `priceLabel` ve "N mağaza" (`metaLabel`).
 *
 * `layout="carousel"`: "Alışverişe devam et" şeridi; sabit kare görsel, her zaman
 * `separated`, eşit yükseklik.
 */
export function DiscoverCard({
  item,
  priority,
  layout = "masonry",
  pooled = false,
}: {
  item: DiscoveryItem;
  priority: boolean;
  layout?: "masonry" | "carousel";
  /** Havuz kartı (karar 0264): başta gizli; ızgara boşluk doldururken açar. */
  pooled?: boolean;
}) {
  const name = decodeHtmlEntities(item.title);
  const carousel = layout === "carousel";
  const title = item.href ? (
    <a href={item.href} className={styles.link}>
      {name}
    </a>
  ) : (
    <span className={styles.link}>{name}</span>
  );
  // Ürün sayfaları site içi gezinmedir: sağ ok. Dış adres olursa çapraz ok.
  const internal = item.href?.startsWith("/") === true;

  return (
    <li
      className={carousel ? styles.carouselItem : styles.item}
      {...(pooled ? { hidden: true, "data-pool": "" } : {})}
    >
      <article className={styles.card} data-layout={layout}>
        <div className={styles.media} data-smart-media>
          {item.imageUrl ? (
            <ProductImage
              src={item.imageUrl}
              // Başlık bağlantı metni; görsel dekoratif (çift okunmasın).
              alt={item.href ? "" : decodeHtmlEntities(item.imageAlt)}
              className={styles.image}
              loading={priority ? "eager" : "lazy"}
              {...(priority ? { fetchPriority: "high" as const } : {})}
              referrerPolicy="no-referrer"
              sizes={carousel ? CAROUSEL_IMAGE_SIZES : IMAGE_SIZES}
            />
          ) : null}
        </div>
        <div className={styles.info} {...(carousel ? {} : { "data-smart-info": "" })}>
          {item.badgeLabel ? <span className={styles.badge}>{item.badgeLabel}</span> : null}
          <h3 className={styles.title}>{title}</h3>
          <div className={styles.footer}>
            {item.priceLabel || item.metaLabel ? (
              <p className={styles.meta}>
                {item.priceLabel ? <span className={styles.price}>{item.priceLabel}</span> : null}
                {item.metaLabel ? <span className={styles.stores}>{item.metaLabel}</span> : null}
              </p>
            ) : (
              <span />
            )}
            {item.href ? (
              <svg
                className={styles.arrow}
                viewBox="0 0 16 16"
                width="16"
                height="16"
                aria-hidden="true"
                focusable="false"
              >
                <path
                  d={internal ? "M6 3.5 10.5 8 6 12.5" : "M4 12 12 4M5.5 4H12v6.5"}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : null}
          </div>
        </div>
      </article>
    </li>
  );
}
