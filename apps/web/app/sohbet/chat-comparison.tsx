import type { ChatComparisonRow, ChatComparisonView, PriceGap } from "@arilla/core";
import { formatTRY, ProductCard } from "@arilla/ui";
import { cardPriceProps } from "../lib/search/search-results.tsx";
import { ChatCompareOpen } from "./chat-compare-open.tsx";
import { ComparisonTable } from "./chat-comparison-table.tsx";
import { CHAT_COPY } from "./chat-copy.ts";
import { ChatCardMenu, ChatCardSave } from "./chat-product-cards.tsx";
import { chatToolProduct } from "./chat-product-display.ts";
import styles from "./sohbet.module.css";

const ROW_LABELS: Record<ChatComparisonRow["key"], string> = {
  condition: "Durum (başlığa göre)",
  brand: "Marka",
  store: "Mağaza",
  offers: "Teklif sayısı",
  titleValues: "Başlıktaki değerler",
};

const CARD_IMAGE_SIZES = "(min-width: 720px) 176px, calc(50vw - 48px)";

function gapText(gap: PriceGap | null): string {
  if (!gap) return CHAT_COPY.compareGapUnknown;
  const notes = [
    ...(gap.approximate ? [CHAT_COPY.compareApproximate] : []),
    ...(gap.startingPrices ? [CHAT_COPY.compareStartingPrices] : []),
  ];
  const base =
    gap.amountTry === 0
      ? CHAT_COPY.compareSamePrice
      : CHAT_COPY.compareGap(formatTRY(gap.amountTry * 100), gap.percent);
  return [base, ...notes].join(" · ");
}

/** Fiyat farkı + doğrulanabilir alanlar tablosu + ayrıntılı karşılaştırma düğmesi (karar 0268). */
export function ChatComparisonDetails({
  view,
  notes = [],
}: {
  view: ChatComparisonView;
  /** Güvenli karşılaştırmanın deterministik açıklama paragrafları. */
  notes?: readonly string[];
}) {
  const products = view.items.map(chatToolProduct);
  const rows = [
    { label: "Fiyat", cells: products.map((p) => p.displayPrice) },
    ...view.rows.map((row) => ({
      label: ROW_LABELS[row.key],
      cells: row.values.map(
        (value) =>
          value ??
          (row.key === "titleValues" ? CHAT_COPY.compareNoDistinct : CHAT_COPY.compareUnknown),
      ),
    })),
  ];
  return (
    <div className={styles.comparisonDetails}>
      <p className={styles.comparisonGap}>
        {view.conditionMismatch ? CHAT_COPY.compareGapCondition : gapText(view.priceGap)}
      </p>
      <ComparisonTable
        compact
        columns={products.map((product) => ({
          key: product.productId,
          header: <a href={`/urun/${product.slug}`}>{product.title}</a>,
        }))}
        rows={rows}
      />
      {notes.map((note) => (
        <p key={note} className={styles.resultsNote}>
          {note}
        </p>
      ))}
      <div>
        <ChatCompareOpen products={products} />
      </div>
    </div>
  );
}

/** Arama bloğundaki görsel karşılaştırma: ürün kartları + ayrıntılar. Kazanan etiketi yoktur. */
export function ChatComparisonBlock({
  view,
  notes,
  labelId,
}: {
  view: ChatComparisonView;
  notes: readonly string[];
  labelId: string;
}) {
  return (
    <section className={styles.comparisonBlock} aria-labelledby={labelId} data-chat-comparison="">
      <h4 id={labelId} className={styles.comparisonHeading}>
        {CHAT_COPY.compareLabel}
      </h4>
      <ul className={styles.answerCardList} aria-labelledby={labelId}>
        {view.items.map((item) => {
          const price = cardPriceProps(item, { merchantOnlySource: true });
          return (
            <li key={item.productId} className={styles.resultItem}>
              <ProductCard
                href={`/urun/${item.slug}`}
                title={item.title}
                brand={item.brandName}
                imageUrl={item.primaryImageUrl}
                imageSizes={CARD_IMAGE_SIZES}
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
      <ChatComparisonDetails view={view} notes={notes} />
    </section>
  );
}
