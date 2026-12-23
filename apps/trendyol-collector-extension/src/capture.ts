/**
 * Icerik betigi (https://www.trendyol.com/*): yonetici bir toplama kosusu actiysa ("arm") ve
 * sayfa urun/liste sayfasiysa, ACIK SAYFADA ZATEN BULUNAN veriyi okur ve yalniz eklenti
 * deposuna yazar. Ag istegi atmaz, gezinmez, tiklamaz; kosu yoksa hicbir sey yapmaz (karar 0118).
 *
 * `document_start`ta calisir: Trendyol urun/liste verisini tasiyan satir ici betigi sayfa
 * yuklendikten sonra DOM'dan siler; `document_idle`ta okunursa veri yoktur ("beklenen sayfa
 * yapisi yok") ve kosu durur. Bu yuzden sayfaya eklenen her satir ici betigin ogesi tutulur;
 * DOM'dan cikarilan bir `<script>` ogesi metnini korur, okuma aninda bunlar kullanilir.
 */

import { readSellerDescription } from "@arilla/core/catalog-collection-description";
import { adapterForUrl, isCollectibleUrl } from "@arilla/core/catalog-collection-sites";
import { capturePage, enqueueCapture } from "@arilla/core/catalog-collection-trendyol-relay";
import { armedRunId, QUEUE_KEY, readQueue } from "./storage.ts";

/** Sayfaya eklenmis (sonra silinmis olsa da) satir ici betikler; en fazla 400. */
const MAX_SEEN_SCRIPTS = 400;
const seenScripts = new Set<HTMLScriptElement>();

function remember(node: Node): void {
  if (seenScripts.size >= MAX_SEEN_SCRIPTS) return;
  if (node instanceof HTMLScriptElement && !node.src) seenScripts.add(node);
}

const observer = new MutationObserver((records) => {
  for (const r of records) for (const n of r.addedNodes) remember(n);
});
observer.observe(document, { childList: true, subtree: true });

/** Canli DOM'daki betikler + silinmeden once gorulenler (tekrar yok). */
function scriptSnapshot(): { querySelectorAll(selector: string): HTMLScriptElement[] } {
  return {
    querySelectorAll: (selector) => {
      // Diger seciciler (karar 0242: gorunen fiyat ogeleri) canli DOM'dan okunur.
      if (selector !== "script") {
        return [...document.querySelectorAll(selector)] as HTMLScriptElement[];
      }
      const all = new Set<HTMLScriptElement>(seenScripts);
      for (const s of document.querySelectorAll("script")) all.add(s);
      return [...all];
    },
  };
}

async function captureOnce(): Promise<void> {
  if (!isCollectibleUrl(location.href)) return;
  if ((await armedRunId()) == null) return;
  const captureId = crypto.randomUUID();
  // Karar 0286: satici aciklamasi yalniz Trendyol URUN sayfasinda, "Urun Aciklamasi" sekmesine tek
  // tiklamayla okunur (gomulu veride yok). Liste sayfalarinda ve diger sitelerde dokunulmaz.
  const site = adapterForUrl(location.href);
  const descriptionHtml =
    site?.id === "trendyol" && site.canonicalProductUrl(location.href)
      ? await readSellerDescription(document, (ms) => new Promise((r) => setTimeout(r, ms))).catch(
          () => null,
        )
      : null;
  const captured = capturePage(scriptSnapshot(), location.href, new Date(), captureId, {
    descriptionHtml,
  });
  const { queue } = enqueueCapture(await readQueue(), captured);
  await chrome.storage.local.set({ [QUEUE_KEY]: queue });
}

let lastHref = "";
async function onPage(): Promise<void> {
  if (location.href === lastHref) return;
  lastHref = location.href;
  await captureOnce();
}

// Yalniz kosu silahliyken YUKLENEN sayfa okunur. Kosu acildiginda zaten acik olan sekme
// OKUNMAZ: kaydirilmis/eski ya da vitrin sayfasi kosuyu "yapi yok" diye durduruyordu.
if (document.readyState === "complete") void onPage();
else window.addEventListener("load", () => void onPage(), { once: true });
// Sayfa ici gezinmede adres degisir ama gomulu veri eski kalabilir; cikarici adres ile gomulu
// kimligi karsilastirip eski veriyi reddeder (stale_embedded_data). Tam yuklemeler yine okunur.
window.addEventListener("popstate", () => void onPage());
