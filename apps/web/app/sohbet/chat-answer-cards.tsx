import {
  buildComparisonView,
  isAliExpressImageVariantsEnabled,
  isSafeCompareEnabled,
  type SearchResultItem,
} from "@arilla/core";
import { ProductCard } from "@arilla/ui";
import { cardTitles } from "../lib/card-titles.ts";
import { cardPriceProps } from "../lib/search/search-results.tsx";
import { ChatComparisonDetails } from "./chat-comparison.tsx";
import { CHAT_COPY } from "./chat-copy.ts";
import { ChatCardMenu, ChatCardSave } from "./chat-product-cards.tsx";
import { chatToolProduct } from "./chat-product-display.ts";
import styles from "./sohbet.module.css";

/** `sohbet.module.css` `.answerCardList`: mobilde iki sütun, geniş ekranda en çok 11rem. */
const ANSWER_CARD_IMAGE_SIZES = "(min-width: 720px) 176px, calc(50vw - 48px)";

/**
 * Karar 0270: sonuç cevabının dayandığı ürünler. Kartlar cevabın yazıldığı turun snapshot'ından,
 * snapshot sırasıyla gelir; fiyat modelin gördüğü fiyattır. Öneri ya da gerekçe metni eklenmez.
 */
export async function ChatAnswerCards({
  cards,
  seq,
  question,
}: {
  cards: Promise<ReadonlyMap<number, readonly SearchResultItem[]>>;
  seq: number;
  /** Cevabı doğuran kullanıcı sorusu (kendi yazdığı değerler "fark" sayılmaz). */
  question: string | null;
}) {
  const items = (await cards).get(seq);
  if (!items || items.length === 0) return null;
  const labelId = `sohbet-cevap-urunleri-${seq}`;
  const aliexpressVariants = isAliExpressImageVariantsEnabled();
  const titles = cardTitles(items);
  // Karar 0268: cevap 2–3 ürüne dayanıyorsa aynı snapshot'tan karşılaştırma ayrıntısı eklenir.
  const comparison = isSafeCompareEnabled() ? buildComparisonView(items, question ?? "") : null;
  return (
    <div className={styles.answerCards}>
      <p id={labelId} className={styles.resultsNote}>
        {CHAT_COPY.answerProducts}
      </p>
      <ul className={styles.answerCardList} aria-labelledby={labelId}>
        {items.map((item) => {
          const price = cardPriceProps(item, { merchantOnlySource: true });
          return (
            <li key={item.productId} className={styles.resultItem}>
              <ProductCard
                href={`/urun/${item.slug}`}
                title={item.title}
                displayTitle={titles.get(item.productId)}
                brand={item.brandName}
                imageUrl={item.primaryImageUrl}
                imageSizes={ANSWER_CARD_IMAGE_SIZES}
                aliexpressVariants={aliexpressVariants}
                quiet
                action={<ChatCardSave product={chatToolProduct(item)} />}
                menu={<ChatCardMenu product={chatToolProduct(item)} />}
                {...price}
                {...(price.minPrice === null && !price.priceLabel
                  ? { priceLabel: CHAT_COPY.priceMissing }
                  : {})}
              />
            </li>
          );
        })}
      </ul>
      {comparison ? <ChatComparisonDetails view={comparison} /> : null}
    </div>
  );
}
