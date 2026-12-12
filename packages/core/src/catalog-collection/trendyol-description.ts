/**
 * Satici aciklamasini DOM'dan okuma (karar 0285). Tarayiciya paketlenir; AG ISTEGI ATMAZ.
 *
 * Gercek sayfa (3 urunde olculdu): aciklama gomulu JSON'da DEGILDIR; istemci tarafinda DOM'a
 * basilir (`.content-description-content`) ve "Urun Aciklamasi" sekmesi secilince gorunur. Yonetici
 * izni (karar 0285): yalniz yoneticinin acik urun sayfasinda, o sekmeye TEK tiklama (ve sekmenin
 * yuklenmesi icin yer tutucuya tek kaydirma). Baska hicbir tiklama, gezinme ya da form yoktur.
 *
 * Alinmayanlar: "Ek Bilgiler" paneli (satici adi/stok), Trendyol SEO metni ve JSON-LD/meta sablonu.
 */

export interface DescriptionElement {
  textContent: string | null;
  innerHTML: string;
  getAttribute(name: string): string | null;
  click(): void;
  scrollIntoView?(options?: { block: "center" }): void;
}

export interface DescriptionDocument {
  querySelector(selector: string): DescriptionElement | null;
  querySelectorAll(selector: string): ArrayLike<DescriptionElement>;
}

const CONTENT_SELECTOR = ".content-description-content";
const PLACEHOLDER_SELECTOR = ".product-description-placeholder";
const TAB_SELECTOR = ".product-content-tabs [role=tab], [role=tab][class*=product-content-tabs]";
const TAB_LABEL = "Ürün Açıklaması";
const MAX_HTML = 120_000;
const POLL_MS = 500;
const MAX_POLLS = 12;

const read = (doc: DescriptionDocument): string | null => {
  const node = doc.querySelector(CONTENT_SELECTOR);
  const html = node?.innerHTML ?? "";
  return html.trim() === "" ? null : html.slice(0, MAX_HTML);
};

function findTab(doc: DescriptionDocument): DescriptionElement | null {
  for (const tab of Array.from(doc.querySelectorAll(TAB_SELECTOR))) {
    if ((tab.textContent ?? "").trim() === TAB_LABEL) return tab;
  }
  return null;
}

/**
 * Satici aciklamasi HTML'i; yoksa (sekme yok = aciklama yok) ya da zamaninda gelmezse null.
 * `wait` enjekte edilir (test ve zaman asimi icin). En cok bir tiklama yapar.
 */
export async function readSellerDescription(
  doc: DescriptionDocument,
  wait: (ms: number) => Promise<void>,
): Promise<string | null> {
  const already = read(doc);
  if (already) return already;
  // Sekmeler gorunum alanina girince olusur: yer tutucuyu bir kez gorunume getir.
  doc.querySelector(PLACEHOLDER_SELECTOR)?.scrollIntoView?.({ block: "center" });
  let tab: DescriptionElement | null = null;
  for (let i = 0; i < MAX_POLLS && !tab; i++) {
    tab = findTab(doc);
    if (!tab) await wait(POLL_MS);
  }
  if (!tab) return null;
  if (tab.getAttribute("aria-selected") !== "true") tab.click();
  for (let i = 0; i < MAX_POLLS; i++) {
    const html = read(doc);
    if (html) return html;
    await wait(POLL_MS);
  }
  return null;
}
