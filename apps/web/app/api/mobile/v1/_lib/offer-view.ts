/**
 * Web'in sunum modelini (`presentOffers`) sözleşme biçimine taşır. Burada kural ya da cümle
 * yoktur: yalnız istemcinin ihtiyaç duymadığı alanlar ayrılır, çıkış yüzeyi eklenir (karar 0405).
 */
import type { MobileOfferHeadline, MobileOfferView } from "@arilla/core";
import { HOME_COPY } from "../../../../home-copy.ts";
import { FX_CREDIT_LABEL, FX_CREDIT_URL } from "../../../../lib/fx-display.tsx";
import {
  OFFER_SURFACES,
  type PresentedHeadline,
  type PresentedOffers,
  STOCK_LABELS,
} from "../../../../lib/offer-presentation.ts";

function headline(source: PresentedHeadline): MobileOfferHeadline {
  if (source.style === "price") {
    const { priceKurus: _price, listPriceKurus: _list, ...text } = source;
    return text;
  }
  if (source.style === "block") {
    const { fxCredit: _credit, ...text } = source;
    return text;
  }
  return source;
}

export function toMobileOfferView(presented: PresentedOffers): MobileOfferView {
  const { primary, offers, foreign } = presented;
  const usesCredit =
    (presented.headline.style === "block" && presented.headline.fxCredit) || offers?.fxCredit;
  return {
    headline: headline(presented.headline),
    sourceLines: presented.sourceLines,
    positionLines: presented.positionLines,
    listPriceNote: presented.listPriceNote,
    fxCredit: usesCredit ? { label: FX_CREDIT_LABEL, url: FX_CREDIT_URL } : null,
    variantPicker: presented.variantPicker,
    primary: primary
      ? {
          offerId: primary.offerId,
          label: primary.label,
          look: primary.look,
          // Web'de yurt dışı birincil çıkış da aynı yüzeyden kaydedilir.
          surface: OFFER_SURFACES.primary,
          soldOut: primary.soldOut,
          totalLabel: primary.totalLabel,
          stockNote: primary.stockNote,
          compareLabel: primary.compareLabel,
        }
      : null,
    offers: offers
      ? {
          title: offers.title,
          countLabel: offers.countLabel,
          rows: offers.rows.map((row) => ({
            ...row,
            stockLabel: STOCK_LABELS[row.stock],
            surface: OFFER_SURFACES.row,
          })),
          bestOfferId: offers.bestOfferId,
          bestOfferLabel: offers.bestOfferLabel,
          disclaimer: offers.disclaimer,
        }
      : null,
    foreign: foreign
      ? {
          ...foreign,
          rows: foreign.rows.map((row) => ({ ...row, surface: OFFER_SURFACES.foreign })),
        }
      : null,
    affiliateNotice: HOME_COPY.affiliateNotice,
  };
}
