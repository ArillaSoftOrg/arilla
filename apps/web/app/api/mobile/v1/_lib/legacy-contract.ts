/**
 * Yayınlanmış ilk uygulamanın (1.0.0, 645d3119) sohbet yanıtından beklediği alanlar (karar 0389).
 * DONDURULMUŞTUR: sunucu değişince burası güncellenmez; kırılıyorsa eski uygulama da kırılır.
 * Yalnız testler kullanır.
 */
type Json = Record<string, unknown>;
type Check = (value: unknown) => boolean;

const str: Check = (v) => typeof v === "string";
const nullableStr: Check = (v) => v === null || typeof v === "string";
const num: Check = (v) => typeof v === "number";
const bool: Check = (v) => typeof v === "boolean";
const list =
  (item: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(item);
const shape =
  (fields: Record<string, Check>): Check =>
  (v) =>
    typeof v === "object" &&
    v !== null &&
    Object.entries(fields).every(([key, check]) => check((v as Json)[key]));

const product = shape({
  productId: num,
  slug: str,
  title: str,
  brand: nullableStr,
  imageUrl: nullableStr,
  price: str,
  source: nullableStr,
  meta: str,
});

const BLOCKS: Record<string, Check> = {
  text: shape({ markdown: str }),
  question: shape({
    question: shape({
      id: str,
      title: str,
      options: list(shape({ label: str, value: str })),
      multi: bool,
      allowCustomAnswer: bool,
      skippable: bool,
    }),
  }),
  products: shape({ heading: nullableStr, products: list(product) }),
  notes: shape({ lines: list(str) }),
  comparison: shape({
    comparison: shape({
      columns: list(shape({ title: str, price: nullableStr, slug: nullableStr })),
      rows: list(shape({ label: str, values: list(nullableStr) })),
      notes: list(str),
    }),
  }),
  chips: shape({ chips: list(shape({ label: str })) }),
  live: shape({
    note: str,
    cards: list(
      shape({
        ref: str,
        title: str,
        priceLine: str,
        badge: str,
        condition: nullableStr,
        sellers: str,
        note: nullableStr,
        imagePath: nullableStr,
        listing: bool,
      }),
    ),
  }),
  linkSource: shape({ site: str, title: nullableStr, price: nullableStr }),
  pending: shape({ reason: (v) => v === "link" || v === "research" }),
  failed: shape({ title: str, description: str }),
};

/** İhlal listesi; boşsa eski uygulama yanıtı çizebilir. */
export function legacyViolations(conversation: unknown): string[] {
  if (!shape({ id: str, title: str, awaitingReply: bool, messages: list(shape({})) })(conversation))
    return ["conversation"];
  const out: string[] = [];
  for (const message of (conversation as { messages: Json[] }).messages) {
    if (message.role === "user") {
      if (!shape({ id: num, seq: num, text: str, imagePath: nullableStr })(message)) {
        out.push(`user ${message.seq}`);
      }
      continue;
    }
    if (!Array.isArray(message.blocks)) {
      out.push(`assistant ${message.seq}`);
      continue;
    }
    for (const block of message.blocks as Json[]) {
      const check = BLOCKS[String(block.type)];
      if (!check?.(block)) out.push(`${message.seq}: ${String(block.type)}`);
    }
  }
  return out;
}
