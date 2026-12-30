/**
 * Sonuç cevabının ürün atıfları (`CHAT_ANSWER_PRODUCT_REFS`; karar 0270).
 *
 * İlke: `p1..p8` -> `productId` eşlemesi model girdisi hazırlanırken SUNUCUDA, kullanıcının gördüğü
 * turun snapshot'ından kurulur. Model ya da istemci ürün kimliği veremez. Kartlar saklanan
 * `productId`'den değil, snapshot satırından çizilir; saklanan atıf yalnız o satırla birebir
 * örtüşürse kullanılır. Snapshot yoksa atıf da kart da yoktur.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import type { SearchResultItem } from "../search/result-types.ts";
import {
  type AnswerParagraph,
  RESULT_FACT_LIMIT,
  type ResultFact,
  toResultFacts,
} from "./answer.ts";
import type { SearchIntent } from "./contract.ts";
import { intentHash, itemsFromSnapshot } from "./snapshot.ts";
import { readSnapshot, type SnapshotItem, type SnapshotRow, viewKeyOf } from "./turn-store.ts";
import type { ChatViewTab } from "./view-tab.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VIEW_KEY_RE = /^[a-z_]{1,24}:[0-9]{1,4}$/;
/** Danışman atıfları listenin herhangi bir sırasını gösterebilir (karar 0356). */
const REF_RE = /^p([1-9]\d{0,2})$/;

export interface AnswerSnapshotSource {
  turnId: string;
  viewKey: string;
}

export interface AnswerProductRef {
  /** Modele verilen kimlik (`p1..p8`). */
  ref: string;
  productId: number;
  /** Snapshot sırası (1 tabanlı). */
  rank: number;
}

export interface AnswerReferences {
  source: AnswerSnapshotSource;
  refs: AnswerProductRef[];
}

/** `pK` her zaman snapshot'ın K. satırıdır; `toResultFacts` ile aynı sıra ve sınır. */
function refsOfSnapshot(items: readonly SnapshotItem[]): AnswerProductRef[] {
  return items.slice(0, RESULT_FACT_LIMIT).map((item, index) => ({
    ref: `p${index + 1}`,
    productId: item.productId,
    rank: item.rank,
  }));
}

/**
 * Snapshot -> modele gidecek gerçekler + aynı satırların atıf tablosu. Arama sonucu "results" değilse
 * (yedek/boş) canlı yoldaki gibi gerçek verilmez.
 */
export function factsFromSnapshot(snapshot: SnapshotRow): {
  facts: ResultFact[];
  references: AnswerReferences;
} {
  const usable = snapshot.versions.mode === "results";
  return {
    facts: usable ? toResultFacts(itemsFromSnapshot(snapshot)) : [],
    references: {
      source: { turnId: snapshot.turnId, viewKey: snapshot.viewKey },
      refs: usable ? refsOfSnapshot(snapshot.items) : [],
    },
  };
}

/** Yalnız doğrulanan paragrafların kanıt gösterdiği atıflar. Boşsa `null`. */
export function citedReferences(
  references: AnswerReferences,
  paragraphs: readonly AnswerParagraph[],
): AnswerReferences | null {
  const cited = new Set(paragraphs.flatMap((p) => p.evidence.map((e) => e.item)));
  const refs = references.refs.filter((r) => cited.has(r.ref));
  return refs.length > 0 ? { source: references.source, refs } : null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Saklanan `payload.answer` -> atıflar. Eski cevaplarda (`source`/`refs` yok), doğrulanmamış cevapta
 * ya da bozuk kayıtta `null`. Doğrulanan paragraflarda geçmeyen atıf atılır.
 */
export function parseAnswerReferences(answer: unknown): AnswerReferences | null {
  if (!isRecord(answer) || answer.validated !== true) return null;
  const { source, refs, paragraphs } = answer;
  if (!isRecord(source) || !Array.isArray(refs) || !Array.isArray(paragraphs)) return null;
  const { turnId, viewKey } = source;
  if (typeof turnId !== "string" || !UUID_RE.test(turnId)) return null;
  if (typeof viewKey !== "string" || !VIEW_KEY_RE.test(viewKey)) return null;
  const cited = new Set(
    paragraphs.flatMap((paragraph) =>
      isRecord(paragraph) && Array.isArray(paragraph.evidence)
        ? paragraph.evidence.map((e) => (isRecord(e) ? e.item : null))
        : [],
    ),
  );
  const out: AnswerProductRef[] = [];
  for (const entry of refs.slice(0, 12)) {
    if (!isRecord(entry)) continue;
    const { ref, productId, rank } = entry;
    if (typeof ref !== "string" || !REF_RE.test(ref) || !cited.has(ref)) continue;
    if (!Number.isInteger(productId) || !Number.isInteger(rank)) continue;
    out.push({ ref, productId: productId as number, rank: rank as number });
  }
  return out.length > 0 ? { source: { turnId, viewKey }, refs: out } : null;
}

/**
 * Atıf -> snapshot satırı. Satır yalnız `pK` konumu, `productId` ve sıra BİRLİKTE örtüşürse alınır.
 * Aynı ürün bir kez; çıktı snapshot sırasındadır.
 */
export function referencedItems(
  items: readonly SnapshotItem[],
  refs: readonly AnswerProductRef[],
): SnapshotItem[] {
  const byProduct = new Map<number, SnapshotItem>();
  for (const ref of refs) {
    const position = Number(REF_RE.exec(ref.ref)?.[1] ?? 0);
    const item = items[position - 1];
    if (!item || item.productId !== ref.productId || item.rank !== ref.rank) continue;
    if (!byProduct.has(item.productId)) byProduct.set(item.productId, item);
  }
  return [...byProduct.values()].sort((a, b) => a.rank - b.rank);
}

/**
 * Cevabın dayandığı sonuç bloğunun snapshot'ı. Kaynak "en son tur" DEĞİL, verilen arama mesajının
 * turudur (`searchSeq - 1`) ve verilen sekmedir. Tur satırı OLUŞTURULMAZ. Snapshot başka bir niyetle
 * hesaplandıysa kullanılmaz. Çağıran konuşma sahipliğini zaten doğrulamış olmalıdır.
 */
export async function findAnswerSnapshot(
  db: Database,
  input: { conversationId: string; searchSeq: number; tab: ChatViewTab; intent: SearchIntent },
): Promise<SnapshotRow | null> {
  const turn = await db.execute<{ id: string }>(sql`
    SELECT id FROM chat_turn
     WHERE conversation_id = ${input.conversationId}::uuid
       AND user_message_seq = ${input.searchSeq - 1}
  `);
  const turnId = turn.rows[0]?.id;
  if (!turnId) return null;
  const snapshot = await readSnapshot(db, turnId, viewKeyOf(input.tab, 1));
  return snapshot && snapshot.versions.intent_hash === intentHash(input.intent) ? snapshot : null;
}

/**
 * Bir konuşmanın cevap kartları, TEK sorguda. Sahiplik ve bütünlük sorgunun içindedir: snapshot,
 * bu kullanıcının bu konuşmasındaki, cevaptan ÖNCEKİ bir tura ait olmalıdır. Anahtar: cevap `seq`.
 */
export async function loadAnswerProductCards(
  db: Database,
  input: {
    userId: number;
    conversationId: string;
    answers: readonly { seq: number; references: AnswerReferences }[];
  },
): Promise<Map<number, SearchResultItem[]>> {
  const out = new Map<number, SearchResultItem[]>();
  if (input.answers.length === 0 || !UUID_RE.test(input.conversationId)) return out;
  const wanted = sql.join(
    input.answers.map(
      ({ references }) =>
        sql`(${references.source.turnId}::uuid, ${references.source.viewKey}::text)`,
    ),
    sql`, `,
  );
  const result = await db.execute<{
    turn_id: string;
    view_key: string;
    user_message_seq: number;
    items: SnapshotItem[];
  }>(sql`
    SELECT r.turn_id, r.view_key, t.user_message_seq, r.items
      FROM chat_turn_result r
      JOIN chat_turn t ON t.id = r.turn_id
      JOIN conversation c ON c.id = t.conversation_id
     WHERE c.id = ${input.conversationId}::uuid AND c.user_id = ${input.userId}
       AND r.state = 'ready' AND (r.turn_id, r.view_key) IN (${wanted})
  `);
  const rows = new Map(result.rows.map((row) => [`${row.turn_id}|${row.view_key}`, row]));
  for (const { seq, references } of input.answers) {
    const row = rows.get(`${references.source.turnId}|${references.source.viewKey}`);
    if (!row || Number(row.user_message_seq) >= seq) continue;
    const items = referencedItems(row.items, references.refs);
    if (items.length > 0) out.set(seq, itemsFromSnapshot({ items }));
  }
  return out;
}
