/**
 * Ürün teklif görünümünün cümleleri (karar 0405). Kurallar `packages/core`'daki
 * `buildProductOfferView`'dadır; burada onun sonucu metne çevrilir. Web ürün sayfası bunu çizer,
 * mobil API aynısını gönderir: iki yüzey ayrı cümle kurmaz, ayrı seçim yapmaz.
 */
import {
  displayedStock,
  foreignOfferTimeNotes,
  formatMinorWithCurrency,
  isKnownOutOfStock,
  type ProductOfferData,
  type ProductOfferView,
  type StockState,
} from "@arilla/core";
import { formatHistoryDate } from "@arilla/core/price-history-view";
import { formatTRY } from "@arilla/ui";
import { HOME_COPY } from "../home-copy.ts";
import {
  approxTryText,
  differenceLabel,
  exitLabel,
  formatElapsed,
  offerShippingLabel,
  offerTotalLabel,
  STOCK_UNKNOWN_LABEL,
  trDateTime,
  unitPriceLabel,
  usesLiveFx,
} from "./offer-copy.ts";

export const STOCK_LABELS: Record<StockState, string> = {
  available: "Stokta",
  unavailable: "Şu an stokta yok",
  unknown: STOCK_UNKNOWN_LABEL,
};

export const SOLD_OUT_PRICE_LABEL = "Stokta yok, son fiyat";

export type PresentedHeadline =
  /** Fiyat farkı bloğu: tutarlar kuruş ve metin olarak. */
  | {
      style: "price";
      /** Görünür "Son görülen fiyat". */
      seenLabel: string | null;
      /** Güncel fiyatta ekran okuyucu etiketi. */
      srLabel: string | null;
      priceKurus: number;
      listPriceKurus: number | null;
      price: string;
      listPrice: string | null;
      saving: string | null;
      unitPrice: string | null;
    }
  | { style: "block"; label: string; price: string; hint: string; fxCredit: boolean }
  | { style: "none"; message: string };

/** `/git` çıkış yüzeyleri: web ve mobil aynı yeri aynı adla kaydeder (kural 8). */
export const OFFER_SURFACES = {
  primary: "product_primary",
  row: "compare",
  foreign: "feed_offers",
} as const;

/** `?boyut=` değeri: tek bir dize, yoksa null. */
export function readSelectedVariant(value: string | string[] | null | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.trim() ? raw.trim() : null;
}

export interface PresentedRow {
  key: string;
  offerId: number;
  merchantName: string;
  variantLabel: string | null;
  note: string | null;
  total: string;
  shipping: string;
  stock: StockState;
  difference: string | null;
  exitLabel: string;
}

export interface PresentedOffers {
  headline: PresentedHeadline;
  /** Fiyatın altındaki kaynak ve güncellenme satırları. */
  sourceLines: string[];
  positionLines: string[];
  listPriceNote: string | null;
  variantPicker: {
    label: "Beden" | "Boyut";
    options: { key: string; label: string; meta: string; available: boolean; selected: boolean }[];
  } | null;
  primary: {
    offerId: number;
    label: string;
    /** `check`: stokta olmayan teklif; dolu eylem değildir. */
    look: "primary" | "check";
    /** Yurt dışı teklif (kargo, vergi belirsiz). */
    foreign: boolean;
    soldOut: { title: string; note: string } | null;
    totalLabel: string | null;
    stockNote: string | null;
    compareLabel: string | null;
  } | null;
  offers: {
    title: string;
    countLabel: string;
    rows: PresentedRow[];
    bestOfferId: number | null;
    bestOfferLabel: string;
    disclaimer: string;
    fxCredit: boolean;
  } | null;
  foreign: {
    title: string;
    rows: { offerId: number; price: string; meta: string; exitLabel: string }[];
    disclaimer: string;
  } | null;
  history: { coverageNote: string | null; emptyMessage: string };
  /** "13.12.2026 tarihinde gözlendi"; güncel fiyatta null. */
  seenOn: string | null;
}

export function presentOffers(
  data: ProductOfferData,
  view: ProductOfferView,
  options: { priceUpdatedAt: Date | null; now: Date },
): PresentedOffers {
  const { variants, headline, primaryOffer, exit, foreignHeadline, sighting } = view;
  const { merchantOffers, foreignOffers } = data;
  const seenOn = sighting?.observedOn
    ? `${formatHistoryDate(sighting.observedOn)} tarihinde gözlendi`
    : null;
  const variantField = view.variantBySize ? "Beden" : "Boyut";
  const fieldInSentence = variantField.toLocaleLowerCase("tr-TR");

  const price = (
    priceKurus: number,
    listPriceKurus: number | null,
    currentLabel: string,
    unitPrice: string | null,
  ): PresentedHeadline => {
    // Tükenmiş fiyat "en uygun teklif" diye sunulmaz (karar 0408).
    const soldOutLabel = view.headlineSoldOut ? SOLD_OUT_PRICE_LABEL : null;
    const seenLabel = sighting ? "Son görülen fiyat" : soldOutLabel;
    const saving = listPriceKurus !== null && listPriceKurus > priceKurus;
    return {
      style: "price",
      seenLabel,
      srLabel: seenLabel ? null : currentLabel,
      priceKurus,
      listPriceKurus,
      price: formatTRY(priceKurus),
      listPrice: saving ? formatTRY(listPriceKurus) : null,
      saving: saving ? `${formatTRY(listPriceKurus - priceKurus)} tasarruf` : null,
      unitPrice,
    };
  };

  let presented: PresentedHeadline;
  if (headline.kind === "variant_best") {
    presented = price(
      headline.best.priceKurus,
      headline.best.listPriceKurus,
      `En uygun teklif, ${headline.option.label}`,
      unitPriceLabel(headline.best) ?? null,
    );
  } else if (headline.kind === "variant_starting") {
    presented = {
      style: "block",
      label: sighting
        ? "Son görülen fiyat"
        : view.headlineSoldOut
          ? SOLD_OUT_PRICE_LABEL
          : "Başlangıç fiyatı",
      price: formatTRY(headline.priceKurus),
      hint: headline.selectedMissing
        ? `Seçtiğin ${fieldInSentence} şu an hiçbir mağazada yok. Başka bir seçenek dene.`
        : `Fiyat ${fieldInSentence} seçimine göre değişir. Karşılaştırmak için bir seçenek seç.`,
      fxCredit: false,
    };
  } else if (headline.kind === "offer") {
    presented = price(headline.priceKurus, headline.listPriceKurus, "En uygun teklif", null);
  } else if (headline.kind === "foreign") {
    presented = {
      style: "block",
      label: sighting ? "Yurt dışı teklifi · Son görülen fiyat" : "Yurt dışı teklifi",
      price: formatMinorWithCurrency(headline.offer.priceMinor, headline.offer.currency),
      hint: `${approxTryText(headline.offer) ?? "Güncel kur olmadığı için TL karşılığı verilmiyor."} Kargo, gümrük ve vergi belirsiz. TL tutarı kesin mağaza satış fiyatı değildir.`,
      fxCredit: usesLiveFx(headline.offer),
    };
  } else {
    const unverified = headline.unverifiedForeign;
    presented = {
      style: "none",
      message:
        unverified && unverified.count > 0
          ? `Güncel fiyat doğrulanamadı.${
              unverified.lastConfirmedAt
                ? ` Yurt dışı teklifi en son ${trDateTime(unverified.lastConfirmedAt)} tarihinde görüldü.`
                : ""
            }`
          : "Şu an bu ürün için mağaza fiyatı yok.",
    };
  }

  // Son fiyat kaydı ile kaynakta son görülme ayrı söylenir; son sürümde olmayan teklif güncel
  // diye sunulmaz (fiyat yine de gizlenmez).
  const sourceLines = foreignHeadline
    ? [
        `Kaynak: ${foreignHeadline.merchantName}`,
        ...foreignOfferTimeNotes(foreignHeadline, trDateTime),
      ]
    : sighting
      ? [[primaryOffer?.merchantName, seenOn].filter(Boolean).join(" · ")]
      : options.priceUpdatedAt
        ? [
            `${primaryOffer ? `${primaryOffer.merchantName} · ` : ""}${formatElapsed(options.priceUpdatedAt, options.now)} önce güncellendi`,
          ]
        : [];

  const showOffers = variants
    ? view.variantRows.length > 0 && (view.variantOfferCount > 1 || !variants.selectedKey)
    : view.offerRows.length > 0;

  const rows: PresentedRow[] = variants
    ? view.variantRows.map(({ row, differenceKurus }) => ({
        key: row.rowKey,
        offerId: row.offerId,
        merchantName: row.merchantName,
        variantLabel: variants.selectedKey ? null : (row.variantLabel ?? "Boyutu belirtilmemiş"),
        note: unitPriceLabel(row) ?? null,
        total: formatTRY(row.effectiveTotal),
        shipping: offerShippingLabel(row),
        stock: displayedStock(row),
        difference:
          differenceKurus === null || row.offerId === view.bestOfferId
            ? null
            : differenceLabel(differenceKurus),
        exitLabel: exitLabel(row),
      }))
    : view.offerRows.map(({ offer, differenceKurus }) => ({
        key: String(offer.offerId),
        offerId: offer.offerId,
        merchantName: offer.merchantName,
        variantLabel: null,
        note: null,
        total: formatTRY(offer.effectiveTotal),
        shipping: offerShippingLabel(offer),
        stock: displayedStock(offer),
        // En uygun satırda farkın yerine rozet durur (`MerchantList` ile aynı).
        difference: offer.offerId === view.bestOfferId ? null : differenceLabel(differenceKurus),
        exitLabel: exitLabel(offer),
      }));

  let primary: PresentedOffers["primary"] = null;
  if (exit) {
    const out = isKnownOutOfStock(exit.offer);
    const count = variants ? view.variantOfferCount : merchantOffers.length;
    const compare = variants ? count > 1 : view.offerRows.length > 0;
    primary = {
      offerId: exit.offer.offerId,
      label: exitLabel(exit.offer),
      look: out ? "check" : "primary",
      foreign: false,
      soldOut: out
        ? {
            title: "Şu an stokta yok",
            note: "Bu bilgi son kontrole ait; mağazada durum değişmiş olabilir.",
          }
        : null,
      totalLabel: offerTotalLabel(exit.offer),
      stockNote: exit.offer.stockUnknown && !exit.offer.inStock ? STOCK_UNKNOWN_LABEL : null,
      compareLabel: compare ? `${count} mağaza ilanını karşılaştır` : null,
    };
  } else if (foreignHeadline) {
    primary = {
      offerId: foreignHeadline.offerId,
      label: `${foreignHeadline.merchantName} sayfasında aç`,
      look: "primary",
      foreign: true,
      soldOut: null,
      totalLabel: null,
      stockNote: null,
      compareLabel: null,
    };
  }

  const { selectedOption } = view;
  return {
    headline: presented,
    sourceLines,
    positionLines: view.positionLines,
    listPriceNote: view.inflatedListPrice
      ? `Liste fiyatı ${formatElapsed(view.inflatedListPrice.raisedAt, options.now)} önce ${formatTRY(view.inflatedListPrice.listPriceKurus)} idi.`
      : null,
    variantPicker: variants
      ? {
          label: variantField,
          options: variants.options.map((option) => {
            const available = option.inStock || option.stockUnknown;
            return {
              key: option.key,
              label: option.label,
              meta: available ? `${formatTRY(option.minPriceKurus)}'den` : "Şu an stokta yok",
              available,
              selected: option.key === variants.selectedKey,
            };
          }),
        }
      : null,
    primary,
    offers: showOffers
      ? {
          title:
            variants && selectedOption
              ? `Mağaza fiyatları, ${selectedOption.label}`
              : "Mağaza fiyatları",
          countLabel: `${variants ? view.variantOfferCount : merchantOffers.length} mağaza ilanı`,
          rows,
          bestOfferId: view.bestOfferId,
          // Doğrulanamayan fiyat "en uygun" diye sunulmaz: rozet yalnız gözlenen sırayı anlatır.
          bestOfferLabel: sighting ? "Son görülen en düşük fiyat" : "En uygun fiyat",
          disclaimer: variants
            ? variants.selectedKey
              ? `Fiyatlar kargo dahil toplamdır, yalnızca bu seçenek için en uygundan sıralanır. ${HOME_COPY.priceDisclaimer} ${HOME_COPY.affiliateNotice}`
              : `Fiyatlar seçeneğe göre gruplanır; farklı boyutlar birbirinin daha uygun alternatifi değildir. ${HOME_COPY.priceDisclaimer} ${HOME_COPY.affiliateNotice}`
            : `Fiyatlar kargo dahil toplamdır, en uygundan sıralanır. ${HOME_COPY.priceDisclaimer} ${HOME_COPY.affiliateNotice}`,
          fxCredit: variants !== null && foreignOffers.some(usesLiveFx),
        }
      : null,
    // Yurt dışı teklifler TL listesine ve fiyat sıralamasına girmez (karar 0121).
    foreign:
      view.foreignList.length > 0
        ? {
            title: "Yurt dışı teklifi",
            rows: view.foreignList.map((offer) => {
              const approx = approxTryText(offer);
              return {
                offerId: offer.offerId,
                price: `${formatMinorWithCurrency(offer.priceMinor, offer.currency)}${approx ? ` · ${approx}` : ""}`,
                meta: `${offer.merchantName} · ${foreignOfferTimeNotes(offer, trDateTime).join(" · ")}`,
                exitLabel: `${offer.merchantName} sayfasında aç`,
              };
            }),
            disclaimer: `Fiyat mağazanın para birimiyle verilir; TL tutarı mağazanın kesin satış fiyatı değildir; kaynağı ve zamanı belirtilen kurla hesaplanır. Kargo, gümrük ve vergi belirsizdir, bu yüzden bu teklif fiyat sıralamasına girmez. ${HOME_COPY.affiliateNotice}`,
          }
        : null,
    history: {
      coverageNote: view.history.coverage
        ? `Geçmiş, bu boyutu satan ${view.history.coverage.compatible} mağazanın ${view.history.coverage.contributing} tanesinin verisini içeriyor.`
        : null,
      emptyMessage: variants
        ? selectedOption
          ? `${selectedOption.label} için henüz yeterli fiyat geçmişi yok.`
          : "Fiyat geçmişi, bir boyut seçildiğinde yalnızca o boyut için gösterilir."
        : "Bu ürün için henüz fiyat gözlemi yok.",
    },
    seenOn,
  };
}
