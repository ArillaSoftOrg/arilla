/**
 * Ana sayfada "tikla­madan yaz" (karar 0377): masaustunde hicbir alan odakta degilken yazilan
 * ilk karakter arama kutusuna gider. Bu dosya YALNIZ saf karar mantigini tutar (DOM'a
 * dokunmaz, birim testlidir); dinleyici `useHomeTypeToSearch` icindedir ve yalniz ana sayfa
 * kutusuyla birlikte monte edilir (genel bir klavye yakalayici degildir).
 */

export interface TypingKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
}

/** Bir code point'ten fazlasi ("Enter", "ArrowDown", "F5"...) yazilabilir karakter degildir. */
function isSingleCharacter(key: string): boolean {
  return [...key].length === 1;
}

/**
 * Bu tus basisi arama kutusuna yazilacak bir karakter baslatiyor mu?
 *
 * - Ctrl/Cmd/Alt kisayollari (tarayici ve sayfa kisayollari) ASLA yakalanmaz.
 * - Istisna 1: Ctrl+Alt birlikte = AltGr (Windows'ta Turkce Q klavyede @ € ~ gibi karakterler).
 * - Istisna 2: yalniz Alt, macOS'ta Option karakter katmanidir (Turkce Q'da Option+Q = @).
 * - Bosluk yakalanmaz: sayfa kaydirma tusudur ve bastaki bosluk bir sey yazmaz.
 * - "Dead" (olu tus: ^ ´ ` ~) ve "Process" (IME baslangici) yalniz odak tasir; tusu yutmayiz,
 *   birlestirme yeni odaktaki kutuda surer.
 */
export function isTypingKey(event: TypingKeyEvent, isMac: boolean): boolean {
  if (event.defaultPrevented || event.isComposing) return false;
  if (event.metaKey) return false;
  const altGraph = event.ctrlKey && event.altKey;
  if (event.ctrlKey && !altGraph) return false;
  if (event.altKey && !altGraph && !isMac) return false;
  if (event.key === "Dead" || event.key === "Process") return !event.ctrlKey && !event.metaKey;
  if (event.key === " ") return false;
  return isSingleCharacter(event.key);
}

/**
 * Odak "bos" mu: hicbir sey odakta degil (govde), yalniz sayfa kokunde ya da ana icerikte.
 * `<main tabIndex={-1}>` (SkipLink hedefi) icindeki bos alana tiklayinca odagi alir; yazi
 * alani degildir, bu yuzden bos sayilir.
 */
export function isIdleFocus(
  active: { tagName: string } | null,
  body: { tagName: string } | null,
): boolean {
  if (active === null) return true;
  if (active === body) return true;
  return ["BODY", "HTML", "MAIN"].includes(active.tagName);
}

/** Kutu en az kismen gorunur mu (gorunmeyen kutuya yazdirip kaydirma yaptirmayiz). */
export function isRectVisible(
  rect: { top: number; bottom: number; height: number },
  viewportHeight: number,
): boolean {
  return rect.height > 0 && rect.bottom > 0 && rect.top < viewportHeight;
}
