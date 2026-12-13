/**
 * Sohbet kaydırma ve mobil klavye yardımcıları (karar 0201, 0300). Saf fonksiyonlar: DOM yok.
 */

/** Alta bu kadar yakınsa (px) kullanıcı "sondadır". */
export const NEAR_BOTTOM_PX = 120;
/** Bundan büyük alt boşluk ekran klavyesidir (araç çubuğu oynamaları daha küçüktür). */
export const KEYBOARD_MIN_PX = 120;

/** Sayfanın altına olan uzaklık (px); negatif olamaz. */
export function distanceFromBottom(
  scrollHeight: number,
  scrollY: number,
  viewportHeight: number,
): number {
  return Math.max(0, scrollHeight - (scrollY + viewportHeight));
}

/**
 * Yeni içerik geldiğinde ekran alta kaydırılsın mı?
 * - Kullanıcı bu turu kendisi gönderdiyse (`userJustSent`) ya da sayfa ilk açılıyorsa evet.
 * - Yanıt geldiğinde kaydırılmaz: kullanıcı okuduğu yerde kalır; yeni içerik görünümün altında
 *   kaldıysa "Yeni yanıt" düğmesi çıkar.
 */
export function shouldAutoScroll(input: { userJustSent: boolean; initial: boolean }): boolean {
  return input.userJustSent || input.initial;
}

/**
 * Ekran klavyesinin kapladığı alt boşluk (px): klavye görsel görünümü küçültür ama düzen
 * görünümünü değil; yapışkan mesaj kutusu bu kadar yukarı alınır. Yakınlaştırma (`scale` > 1)
 * klavye DEĞİLDİR: erişilebilirlik için büyüten kullanıcıda kutu yerinden oynatılmaz.
 * Gürültü (≤1 px) yok sayılır.
 */
export function keyboardInsetPx(
  layoutHeight: number,
  viewport: { height: number; offsetTop: number; scale?: number },
): number {
  if ((viewport.scale ?? 1) > 1.01) return 0;
  const inset = layoutHeight - viewport.height - viewport.offsetTop;
  return inset > 1 ? Math.round(inset) : 0;
}
