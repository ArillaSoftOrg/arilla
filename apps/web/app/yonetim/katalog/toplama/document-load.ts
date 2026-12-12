/**
 * Katalog toplama sayfasinin kaynak magazaya baglanma izni (karar 0117) `connect-src`
 * basligindadir ve tarayici CSP'yi BELGE yuklenirken uygular. Panelden istemci tarafi
 * gecisle (next/link) gelinirse ilk yuklenen sayfanin CSP'si (`connect-src 'self'`) kalir
 * ve kaynak istegi tarayicida engellenir ("Failed to fetch"). Bu modul, sayfanin bu yolda
 * dogrudan yuklenip yuklenmedigini belirler; yuklenmediyse toplayici istek atmaz.
 */
export const COLLECTION_PAGE_PATH = "/yonetim/katalog/toplama";
/**
 * Karar 0230: tek toplama merkezi iki yolda acilir. Kok yol ve Trendyol eklentisinin (0.3.x relay
 * yalniz bu yola eslesir) actigi eski yol AYNI sayfayi gosterir; ikisi de toplama CSP'sini alir.
 */
export const COLLECTION_TRENDYOL_PATH = "/yonetim/katalog/toplama/trendyol";
export const COLLECTION_PAGE_PATHS: readonly string[] = [
  COLLECTION_PAGE_PATH,
  COLLECTION_TRENDYOL_PATH,
];

function pathOf(url: string): string | null {
  try {
    return new URL(url, "https://x.invalid").pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/**
 * `navigationUrl`: `performance.getEntriesByType("navigation")[0].name` (belgenin ilk
 * yuklendigi adres). Bilinmiyorsa guvenli taraf: yuklenmemis sayilir.
 */
export function loadedAsDocumentAt(
  navigationUrl: string | undefined,
  path: string | readonly string[],
): boolean {
  if (!navigationUrl) return false;
  try {
    const loaded = new URL(navigationUrl).pathname.replace(/\/+$/, "");
    return typeof path === "string" ? loaded === path : path.includes(loaded);
  } catch {
    return false;
  }
}

/** Tarayicida: bu belge toplama sayfasi olarak mi yuklendi (CSP izni gecerli mi)? */
export function collectionPageLoadedAsDocument(): boolean {
  if (typeof performance === "undefined") return false;
  const [nav] = performance.getEntriesByType("navigation");
  return loadedAsDocumentAt(nav?.name, COLLECTION_PAGE_PATHS);
}

/**
 * Sayfa acilisinda otomatik yeniden yukleme karari. Yalniz gezinme kaydi VAR ve baska yolu
 * gosteriyorsa dogru: kayit yoksa (eski tarayici) yeniden yukleme dongusune girilmez; o durumda
 * baslatmadan once `collectionPageLoadedAsDocument` istegi yine engeller.
 */
export function needsReloadForCollection(
  navigationUrl: string | undefined,
  currentPath: string = COLLECTION_PAGE_PATH,
): boolean {
  const current = pathOf(currentPath);
  // Bilinmeyen yolda yeniden yukleme yok (dongu olusmasin); ilk belge su anki yolsa CSP gecerli.
  if (!current || !COLLECTION_PAGE_PATHS.includes(current)) return false;
  return Boolean(navigationUrl) && !loadedAsDocumentAt(navigationUrl, current);
}

export const RELOAD_REQUIRED_TEXT =
  "Bu sayfa panel içinden açıldığı için tarayıcı kaynak mağazaya bağlanma iznini (CSP) uygulamadı; istek atılmadı. Sayfa yeniden yükleniyor, ardından yeniden başlatın.";

/**
 * Zamanlanmis toplama yoklamasi bu turda calisabilir mi (karar 0287)? Sunucu bayragi acik OLSA DA
 * bu sekmede yonetici "zamanlanmis toplamayi baslat" demedikce (`armed`, varsayilan KAPALI ve
 * sayfa her yuklendiginde sifirlanir) hicbir kosu kendiliginden baslamaz: test ya da elle toplama
 * sirasinda sayfayi acik birakmak yanlislikla toplu zamanlanmis kosu baslatamaz.
 */
export function scheduledTickAllowed(state: {
  autoEnabled: boolean;
  armed: boolean;
  visible: boolean;
  loadedAsDocument: boolean;
  anyBusy: boolean;
  running: boolean;
}): boolean {
  return (
    state.autoEnabled &&
    state.armed &&
    state.visible &&
    state.loadedAsDocument &&
    !state.anyBusy &&
    !state.running
  );
}
