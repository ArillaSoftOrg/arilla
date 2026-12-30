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

/** İlk açılışta düzen bu kadar süre büyümediyse (ms) oturmuş sayılır; alta tutma biter. */
export const INITIAL_SETTLE_QUIET_MS = 600;
/** İlk açılışta alta tutmanın üst sınırı (ms): yavaş ağda bile sonsuza kadar sürmez. */
export const INITIAL_SETTLE_MAX_MS = 4000;

/**
 * İlk açılışta düzen büyürken alta tutulsun mu? Tarayıcı geri/ileri ile sayfayı yeniden açtıysa ve
 * kaydırma konumu geri yüklendiyse (`scrollY` > 0) o konum kullanıcınındır: zorla alta alınmaz.
 */
export function shouldFollowInitialLayout(input: {
  navigationType: string | undefined;
  scrollY: number;
}): boolean {
  if (input.navigationType === "back_forward") return false;
  return input.scrollY < 4;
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

/** Üst çubuğun (sabit başlık) altında kullanıcı mesajının durması gereken boşluk (px). */
export const REPLY_TOP_OFFSET_PX = 72;

/**
 * Yanıt geldiğinde kaydırma miktarı (px, `window.scrollBy` için) ya da `null` (kaydırma yok).
 * Sayfanın sonuna ATLANMAZ: kullanıcı mesajı ve yanıtın başı görünür kalır. Kullanıcı mesajı
 * zaten görünürse hiçbir şey yapılmaz (içerik aşağı doğru büyür); ekran dışına çıkmışsa mesajın
 * üstü başlığın altına hizalanır.
 */
export function replyAnchorDelta(input: {
  /** Kullanıcı mesajının görünüm üstüne göre üst kenarı. */
  userTop: number;
  /** Yanıtın görünüm üstüne göre üst kenarı. */
  replyTop: number;
  viewportHeight: number;
  /** Alttaki yapışkan alanın (mesaj kutusu, panel) yüksekliği. */
  dockHeight: number;
  topOffset?: number;
}): number | null {
  const top = input.topOffset ?? REPLY_TOP_OFFSET_PX;
  const visibleBottom = input.viewportHeight - input.dockHeight;
  const userVisible = input.userTop >= top - 1 && input.userTop < visibleBottom - 24;
  const replyStartVisible = input.replyTop >= top - 1 && input.replyTop < visibleBottom - 24;
  if (userVisible && replyStartVisible) return null;
  const delta = Math.round(input.userTop - top);
  return Math.abs(delta) < 2 ? null : delta;
}
