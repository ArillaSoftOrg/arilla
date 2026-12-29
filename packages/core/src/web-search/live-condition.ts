/**
 * Ürün durumu etiketi (karar 0322 eki): yenilenmiş ve ikinci el teklifler kartta AÇIKÇA etiketlenir; yeni ürün gibi
 * gösterilmez. Saf modül (model, DB, ağ, ortam yok). Kaynaklar: sağlayıcının `second_hand_condition` alanı, başlık ve
 * mağaza adı. Etiket bir uyarıdır, eleme değildir: kullanıcı yenilenmiş ürün de isteyebilir.
 */
import { asciiFold } from "./query.ts";

export type LiveCondition = "refurbished" | "second_hand";

/** "yenilenmis", "yenilenen", "refurbished", "renewed", "yenilenmiş" (aksan katlanmış); "yenilenmemis" DEĞİL. */
const REFURBISHED =
  /(?<![a-z0-9])(yenilen(?!me)\p{L}*|refurb\p{L}*|renewed|yenileme\s+urun\p{L}*|certified\s+pre\s*owned)(?![a-z0-9])/u;
/** "ikinci el", "2. el", "kullanilmis", "second hand", "pre-owned", "açık kutu" (açılmış kutu satışı ikinci el sayılır). */
const SECOND_HAND =
  /(?<![a-z0-9])(ikinci\s+el|2\s*\.?\s*el|second\s*-?\s*hand|pre\s*-?\s*owned|used|kullanilmis|acik\s+kutu|open\s+box)(?![a-z0-9])/u;
/** Yenilenmiş cihaz satan mağaza adlarının kendisi (örn. "Myrefurbished"): başlıkta etiket olmayabilir. */
const REFURBISHED_SELLER = /(refurb|yenilenmis|renewed)/u;

const fold = (text: string | null | undefined): string =>
  text ? asciiFold(text).toLowerCase().replace(/\s+/g, " ").trim() : "";

/**
 * Başlıktan, sağlayıcının durum alanından ve mağaza adından durumu çıkarır. Yenilenmiş, ikinci elden önce gelir
 * ("İkinci El Yenilenmiş" yenilenmiş sayılır). Hiçbiri yoksa `null` (etiket verilmez; "yeni" iddiası da yapılmaz).
 */
export function liveCondition(input: {
  title?: string | null;
  secondHandCondition?: string | null;
  seller?: string | null;
  details?: readonly string[];
}): LiveCondition | null {
  const text = [input.title, input.secondHandCondition, ...(input.details ?? [])]
    .map(fold)
    .filter(Boolean)
    .join(" | ");
  if (REFURBISHED.test(text)) return "refurbished";
  if (REFURBISHED_SELLER.test(fold(input.seller))) return "refurbished";
  if (SECOND_HAND.test(text)) return "second_hand";
  return null;
}
