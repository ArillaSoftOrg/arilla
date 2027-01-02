import { type DiscoveryItem, ProductImage } from "@arilla/ui";
import { SaveHeart } from "../favorites/saved-products.tsx";
import { decodeHtmlEntities } from "./decode-entities.ts";
import styles from "./discover.module.css";

/** Oran bilinmeden önce ayrılan yer (4:5): CLS'i azaltır; yüklenince gerçek oran uygulanır. */
const IMAGE_SIZES = "(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw";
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
        {item.productId ? (
          <div className={styles.save}>
            <SaveHeart productId={item.productId} title={name} />
          </div>
        ) : null}
        <div className={styles.info} {...(carousel ? {} : { "data-smart-info": "" })}>
          {item.badgeLabel ? <span className={styles.badge}>{item.badgeLabel}</span> : null}
          {item.brand ? <p className={styles.brand}>{item.brand}</p> : null}
          <h3 className={styles.title}>{title}</h3>
          {item.priceLabel ? <p className={styles.price}>{item.priceLabel}</p> : null}
          {item.metaLabel ? <p className={styles.stores}>{item.metaLabel}</p> : null}
        </div>
      </article>
    </li>
  );
}
