/**
 * Canlı yanıtın metin dışı parçaları (ürün kartları, sekmeler, oy/kopyala, öneriler) hazır olduğunda
 * hafif geçişle belirir. Yalnız sunumdur: öğe baştan DOM'dadır ve tıklanabilir, veri beklemez. Her
 * bileşen bir kez oynar (`claimEntrance`); geçmiş sohbetler işaretsiz olduğundan hiç oynamaz.
 */
import { claimEntrance } from "./chat-reveal.ts";

export const ENTER_MS = 200;
export const STAGGER_MS = 80;
/** Ekran dışındaki uzun listede son kart bekletilmez. */
export const MAX_STAGGER_MS = 960;

/** Liste öğeleri ile gövdenin ve sonuç bloğunun doğrudan parçaları. */
const PARTS = "li, :scope > *, [data-search-mode] > *, [data-link-state] > *";

export function watchEntrances(root: HTMLElement, turn: string): () => void {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return () => {};
  const done = new WeakSet<Element>();
  /** Her listenin sıradaki boş kademesi. */
  const queue = new WeakMap<Element, number>();

  function scan(): void {
    const now = performance.now();
    for (const element of root.querySelectorAll<HTMLElement>(PARTS)) {
      // Izgara sütun sayısını seçerken kartları boyamaz (`data-deciding`); görünür olunca oynar.
      if (done.has(element) || element.closest("[data-deciding]")) continue;
      // Metin kendi hızında görünür; liste taşıyan kutuda kutu değil öğeler oynar.
      if (element.closest("[data-markdown]") || element.querySelector("[data-markdown], li")) {
        continue;
      }
      if (element.matches("[data-markdown], [data-copy-source]")) continue;
      done.add(element);
      if (!claimEntrance(turn, identity(element))) continue;
      let delay = 0;
      if (element.tagName === "LI" && element.parentElement) {
        const at = Math.max(now, queue.get(element.parentElement) ?? 0);
        delay = Math.min(at - now, MAX_STAGGER_MS);
        queue.set(element.parentElement, at + STAGGER_MS);
      }
      element.animate?.(
        [
          { opacity: 0, transform: "translateY(6px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: ENTER_MS, delay, easing: "ease-out", fill: "backwards" },
      );
    }
  }

  scan();
  const observer = new MutationObserver(scan);
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributeFilter: ["data-deciding"],
  });
  return () => observer.disconnect();
}

/** DOM düğümü yenilense de aynı kalan ad: bağlantı hedefi ya da sınıf + metin. */
function identity(element: HTMLElement): string {
  const href = element.querySelector("a[href]")?.getAttribute("href");
  const scope = element.tagName === "LI" ? element.parentElement : element;
  return [
    element.tagName,
    scope?.getAttribute("class"),
    scope?.getAttribute("aria-labelledby"),
    href ?? element.textContent?.slice(0, 80),
  ].join("|");
}
