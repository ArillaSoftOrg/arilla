/**
 * Asistan metninin okuma hızında görünmesi. Yanıt sunucudan tek parça gelir; burada yalnız SUNUM
 * zamanlanır: metin DOM'da eksiksizdir (kopyalama, ekran okuyucu) ve yeri baştan ayrılır. Hız sabittir;
 * hiçbir koşulda hızlanmaz. Ürün kartları metnin gösterimi bitince çizilir (`AfterReveal`, karar 0348). Zaman çizelgesi modülde tutulur: aynı yanıt ön
 * izlemeden sunucu bloğuna geçerken (yeniden bağlanma) kaldığı yerden sürer, bittiyse tekrar
 * oynamaz. Yalnız bu tarayıcı oturumunda gönderilen turlar işaretlenir; geçmiş işaretsizdir.
 */

export const WORDS_PER_SECOND = 18;
const WORDS_PER_CHUNK = 3;
export const CHUNK_MS = (WORDS_PER_CHUNK * 1000) / WORDS_PER_SECOND;
/** `chat-markdown.module.css` `.reveal` süresi. */
export const FADE_MS = 240;

interface Turn {
  /** Sıradaki bloğun en erken başlayacağı an. */
  end: number;
  starts: Map<string, number>;
  /** Giriş geçişini bir kez oynamış bileşenler. */
  entered: Set<string>;
}

const turns = new Map<string, Turn>();

export function revealTurnKey(conversationId: string, seq: number): string {
  return `${conversationId}:${seq}`;
}

export function markRevealTurn(key: string): void {
  if (!turns.has(key)) turns.set(key, { end: 0, starts: new Map(), entered: new Set() });
}

export function isRevealTurn(key: string): boolean {
  return turns.has(key);
}

/**
 * Bloğun başlangıcından bu yana geçen süre (ms; eksi = sırası gelmedi). Bloklar ilk çizim
 * sırasıyla art arda dizilir. `null`: animasyon yok (işaretsiz tur ya da blok tamamlanmış).
 */
export function revealElapsed(key: string, text: string, now: number): number | null {
  const turn = turns.get(key);
  if (!turn) return null;
  const chunks = Math.ceil(wordCount(text) / WORDS_PER_CHUNK);
  let start = turn.starts.get(text);
  if (start === undefined) {
    start = Math.max(now, turn.end);
    turn.starts.set(text, start);
    turn.end = start + chunks * CHUNK_MS;
  }
  const elapsed = now - start;
  return elapsed >= chunks * CHUNK_MS + FADE_MS ? null : elapsed;
}

/** Bu turda sıraya girmiş metnin görünmesine kalan süre (ms); 0 = hepsi göründü ya da işaretsiz tur. */
export function revealRemaining(key: string, now: number): number {
  const turn = turns.get(key);
  if (!turn || turn.starts.size === 0) return 0;
  return Math.max(0, turn.end + FADE_MS - now);
}

/** Bileşen bu turda ilk kez mi görünüyor; yeniden bağlanma ve sekme değişimi tekrar oynatmaz. */
export function claimEntrance(key: string, component: string): boolean {
  const turn = turns.get(key);
  if (!turn || turn.entered.has(component)) return false;
  turn.entered.add(component);
  return true;
}

function wordCount(text: string): number {
  return text.match(/\S+/g)?.length ?? 0;
}

interface Node {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}

/** Yalnız metni değil işaretini de (madde imi, tablo çizgisi) ilk kelimesiyle gösterilen öğeler. */
const BLOCKS = new Set(["li", "table", "pre"]);
/** Dar ekranda sırası gelene kadar yer kaplamayan öğeler (hücreler değil: sütunlar kaymasın). */
const TIMED = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "tr", "hr"]);
/** Bu öğelerin doğrudan çocuğu `span` olamaz; aralarındaki boşluk olduğu gibi kalır. */
const CHUNK_RE = new RegExp(`\\s*(?:\\S+\\s*){1,${WORDS_PER_CHUNK}}`, "g");

/** rehype eklentisi: metni kelime gruplarına böler, her gruba kendi gecikmesini verir. */
export function rehypeReveal({ elapsed, className }: { elapsed: number; className: string }) {
  return (tree: Node): void => {
    let index = 0;
    const at = (chunk: number) => Math.round(chunk * CHUNK_MS);
    const delay = (chunk: number) => `animation-delay:${Math.round(chunk * CHUNK_MS - elapsed)}ms`;
    const walk = (node: Node): void => {
      if (!node.children) return;
      node.children = node.children.flatMap((child): Node[] => {
        if (child.type === "text" && child.value?.trim()) {
          return (child.value.match(CHUNK_RE) ?? [child.value]).map((value) => ({
            type: "element",
            tagName: "span",
            properties: { className: [className], dataAt: at(index), style: delay(index++) },
            children: [{ type: "text", value }],
          }));
        }
        if (child.type === "element") {
          const tag = child.tagName ?? "";
          child.properties = {
            ...child.properties,
            ...(TIMED.has(tag) || BLOCKS.has(tag) ? { dataAt: at(index) } : {}),
            ...(BLOCKS.has(tag) ? { className: [className], style: delay(index) } : {}),
          };
        }
        walk(child);
        return [child];
      });
    };
    walk(tree);
  };
}

/**
 * Dar ekran: sırası gelmeyen metin yer kaplamaz, alan içerik geldikçe büyür. `display` açılınca CSS
 * geçişi baştan başladığı için gecikme sıfırlanır. Dönen işlev her şeyi görünür bırakır.
 */
export function holdUntilDue(root: HTMLElement, elapsed: number): () => void {
  const held: HTMLElement[] = [];
  const timers: ReturnType<typeof setTimeout>[] = [];
  for (const element of [root, ...root.querySelectorAll<HTMLElement>("[data-at]")]) {
    const wait = Number(element.dataset.at ?? 0) - elapsed;
    if (wait <= 0) continue;
    held.push(element);
    element.style.display = "none";
    element.style.animationDelay = "0ms";
    timers.push(setTimeout(() => element.style.removeProperty("display"), wait));
  }
  return () => {
    for (const timer of timers) clearTimeout(timer);
    for (const element of held) element.style.removeProperty("display");
  };
}
