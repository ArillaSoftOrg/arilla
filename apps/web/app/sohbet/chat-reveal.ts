/**
 * Asistan metninin okuma hızında görünmesi. Yanıt sunucudan tek parça gelir; burada yalnız SUNUM
 * zamanlanır: metin DOM'da eksiksizdir (kopyalama, ekran okuyucu) ve yeri baştan ayrılır, böylece
 * altındaki ürün kartları beklemez ve kaymaz. Zaman çizelgesi modülde tutulur: aynı yanıt ön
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
}

const turns = new Map<string, Turn>();

export function revealTurnKey(conversationId: string, seq: number): string {
  return `${conversationId}:${seq}`;
}

export function markRevealTurn(key: string): void {
  if (!turns.has(key)) turns.set(key, { end: 0, starts: new Map() });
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
/** Bu öğelerin doğrudan çocuğu `span` olamaz; aralarındaki boşluk olduğu gibi kalır. */
const CHUNK_RE = new RegExp(`\\s*(?:\\S+\\s*){1,${WORDS_PER_CHUNK}}`, "g");

/** rehype eklentisi: metni kelime gruplarına böler, her gruba kendi gecikmesini verir. */
export function rehypeReveal({ elapsed, className }: { elapsed: number; className: string }) {
  return (tree: Node): void => {
    let index = 0;
    const delay = (at: number) => `animation-delay:${Math.round(at * CHUNK_MS - elapsed)}ms`;
    const walk = (node: Node): void => {
      if (!node.children) return;
      node.children = node.children.flatMap((child): Node[] => {
        if (child.type === "text" && child.value?.trim()) {
          return (child.value.match(CHUNK_RE) ?? [child.value]).map((value) => ({
            type: "element",
            tagName: "span",
            properties: { className: [className], style: delay(index++) },
            children: [{ type: "text", value }],
          }));
        }
        if (child.type === "element" && BLOCKS.has(child.tagName ?? "")) {
          child.properties = {
            ...child.properties,
            className: [className],
            style: delay(index),
          };
        }
        walk(child);
        return [child];
      });
    };
    walk(tree);
  };
}
