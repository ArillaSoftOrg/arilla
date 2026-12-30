/**
 * Sohbette canlı (harici) ürün kartlarının saf gösterim yardımcıları (karar 0322, Faz C-2).
 * Katalog kartından AYRI görünür: kaynak etiketi, "listedeki fiyat" notu ve eksik işlevler (karşılaştırma,
 * benzerleri) gösterilmez; çünkü bu işlevler harici ürünler için henüz yoktur.
 */
import type { LiveChatCard, LiveLinkResult } from "@arilla/core";

export const CHAT_LIVE_COPY = {
  sourceBadge: "İnternetten",
  sourceNote:
    "Bu ürünler katalogda yok; internet aramasından geldi. Fiyatlar mağaza listesinden alındı.",
  priceUnknown: "Fiyat doğrulanamadı",
  priceListed: "listedeki fiyat",
  sellersFrom: "Mağazalar",
  offers: (n: number) => `${n} mağaza teklifi`,
  expired: "Bu sonuçların süresi doldu. İstersen internette yeniden arayabilirim.",
  linkButton: "Mağaza bağlantısını getir",
  linkBusy: "Bağlantı çözümleniyor…",
  linkOpen: "Mağazada aç",
  alternativesTitle: "Aynı üründe diğer satıcılar",
  otherColors: (n: number) => `${n} teklif başka renkte, ayrı tutuldu.`,
  excluded: (n: number) => `${n} teklif farklı model ya da kapasite olduğu için listelenmedi.`,
  priceChanged: (current: string, delta: string) =>
    `Mağazadaki güncel fiyat ${current} (listedekinden ${delta}).`,
  outOfStock: "Mağaza stokta yok görünüyor.",
  campaign: (discount: string) => `Kampanya: ${discount} indirimli.`,
  conditionLabel: { refurbished: "Yenilenmiş", second_hand: "İkinci el" },
  conditionNote: {
    refurbished:
      "Bu teklif yenilenmiş (yeni olmayan) bir ürün için; durumunu mağaza sayfasında doğrula.",
    second_hand: "Bu teklif ikinci el bir ürün için; durumunu mağaza sayfasında doğrula.",
  },
  priceFrom: (seller: string) => `${seller} fiyatı`,
} as const;

const TRY = new Intl.NumberFormat("tr-TR", {
  style: "currency",
  currency: "TRY",
  maximumFractionDigits: 0,
});

/** Kuruş tamsayısı -> "₺1.949"; kayan nokta yok (kuruş 100'e bölünürken yuvarlanır). */
export function formatLiveKurus(kurus: number | null): string | null {
  return kurus === null ? null : TRY.format(Math.round(kurus / 100));
}

export function liveCardPrice(card: LiveChatCard): string {
  const price = formatLiveKurus(card.priceKurus);
  return price === null ? CHAT_LIVE_COPY.priceUnknown : price;
}

/** Kartın fiyat satırı: "₺25.626 · Myrefurbished fiyatı · listedeki fiyat" (fiyatı veren mağaza açıkça yazılır). */
export function liveCardPriceLine(card: LiveChatCard): string {
  // İlan kartı (karar 0342): fiyat yalnız başlıkta yazıyorsa; doğrulanmış değildir.
  if (card.listing) {
    return card.priceKurus === null
      ? LISTING_COPY.priceUnknown
      : `${formatLiveKurus(card.priceKurus)} · ${LISTING_COPY.priceInTitle}`;
  }
  const parts = [liveCardPrice(card)];
  if (card.priceKurus !== null) {
    if (card.priceSeller) parts.push(CHAT_LIVE_COPY.priceFrom(card.priceSeller));
    parts.push(CHAT_LIVE_COPY.priceListed);
  }
  return parts.join(" · ");
}

export const LISTING_COPY = {
  sourceNote:
    "Bu ilanlar katalogda yok; ilan sitelerine ait arama motoru sonuçlarıdır ve doğrulanmadı.",
  badge: "İlan",
  priceUnknown: "Fiyatı ilanda gör",
  priceInTitle: "ilan başlığında yazan fiyat",
  linkButton: "İlan bağlantısını getir",
  linkOpen: "İlana git",
} as const;

/** Yenilenmiş / ikinci el etiketi; yeni ya da bilinmeyen durumda `null` (etiket uydurulmaz). */
export function liveConditionLabel(condition: LiveChatCard["condition"]): string | null {
  return condition ? CHAT_LIVE_COPY.conditionLabel[condition] : null;
}

/** Çözümleme sonucunun kullanıcıya gösterilecek ek satırları (boş olanlar yazılmaz). */
export function liveLinkNotes(link: LiveLinkResult): string[] {
  const notes: string[] = [];
  if (link.condition) notes.push(CHAT_LIVE_COPY.conditionNote[link.condition]);
  if (link.priceChanged && link.currentPriceKurus !== null && link.priceDeltaKurus !== null) {
    const delta = formatLiveKurus(Math.abs(link.priceDeltaKurus)) ?? "";
    notes.push(
      CHAT_LIVE_COPY.priceChanged(
        formatLiveKurus(link.currentPriceKurus) ?? "",
        link.priceDeltaKurus > 0 ? `${delta} fazla` : `${delta} eksik`,
      ),
    );
  }
  if (link.campaignDiscountKurus !== null) {
    notes.push(CHAT_LIVE_COPY.campaign(formatLiveKurus(link.campaignDiscountKurus) ?? ""));
  }
  if (link.outOfStock) notes.push(CHAT_LIVE_COPY.outOfStock);
  if (link.otherColorCount > 0) notes.push(CHAT_LIVE_COPY.otherColors(link.otherColorCount));
  if (link.excludedCount > 0) notes.push(CHAT_LIVE_COPY.excluded(link.excludedCount));
  return notes;
}

/** Karar 0357: kullanıcı istemeden yapılan otomatik internet aramasının metinleri (docs/copy.md `chat.live_auto.*`). */
export const CHAT_LIVE_AUTO_COPY = {
  intro: "Aradığın ürünü katalogda bulamadım, internette de baktım.",
  exactTitle: "Aradığın ürünün internetteki karşılıkları",
  noExact: "Aradığın ürünün tam karşılığını internette de bulamadım.",
  similarTitle: "Benzer ürünler",
  noneFound: "İnternette de baktım ama uygun ürün bulamadım.",
  exactTitleFor: (name: string) => `${name}: internetteki karşılıkları`,
  noExactFor: (name: string) => `${name} için tam karşılığı internette de bulamadım.`,
  similarTitleFor: (name: string) => `${name}: benzer ürünler`,
  noneFoundFor: (name: string) => `${name} için internette uygun ürün bulamadım.`,
} as const;

/** Otomatik internet aramasında tam karşılık bulundu mu (sonuç bloğu katalog ızgarasının ÜSTÜNE alınır). */
export function autoHasExact(payload: {
  groups: readonly { exactRefs: readonly string[] }[];
}): boolean {
  return payload.groups.some((group) => group.exactRefs.length > 0);
}

/** Otomatik internet aramasında gösterilecek ürün var mı. */
export function autoHasProducts(payload: {
  groups: readonly { live: { status: string; refs: readonly string[] } }[];
}): boolean {
  return payload.groups.some((group) => group.live.status === "ok" && group.live.refs.length > 0);
}

export const CHAT_LIVE_FOLLOW_COPY = {
  compareTitle: "Karşılaştırma",
  unknown: "bilinmiyor",
  sellers: "Mağaza",
  price: "Listedeki fiyat",
  source: "Kaynak",
  sourceCatalog: "Katalog",
  sourceLive: "İnternetten",
  differences: "Başlıklardan çıkan farklar",
  gap: (gap: string) => `Fiyat farkı: ${gap}`,
  adviceTitle: "Değerlendirme",
  lowest: "En düşük listelenen fiyat",
  highest: "En yüksek listelenen fiyat",
  spread: (gap: string) => `Aradaki fark: ${gap}`,
  expired: "Bu sonuçların süresi doldu; eski bilgiler güncelmiş gibi gösterilmiyor.",
  aiTitle: "Yapay zekâ değerlendirmesi",
  aiNote:
    "Yalnız başlık, mağaza ve listedeki fiyata dayanır; teknik özellik ya da stok bilgisi yoktur.",
  aiPicks: "Öne çıkanlar",
  aiNotes: "Notlar",
  aiUnavailable:
    "Yapay zekâ değerlendirmesi hazırlanamadı; yalnız doğrulanabilir bilgiler gösteriliyor.",
} as const;
