/**
 * Karar 0312 — sohbet çağrı muhasebesi.
 *
 * `api_usage` satırı bir FİZİKSEL model isteğidir (HTTP denemesi). Bir turun kullanıcıya hizmet eden
 * MANTIKSAL çağrıları ayrı sayılır:
 *   chat     : yorumlayıcı/Director (`chat_turn`) + Composer (`chat_analysis`) → tur başına en çok 2 mantıksal
 *   research : araştırma (`chat.research`: yönlendirici/plan/okuma/yazma, `chat.research_search`: arama
 *              sağlayıcısı) → AYRI, sınırlı bütçe (karar 0273); sohbetin 2 çağrı tavanına girmez
 *   shadow   : gölge çağrılar (`*.shadow`) → ayrı sayaç/tavan; kullanıcıya hak düşmez
 * Retry aynı mantıksal çağrının denemesidir (ek satır, ek mantıksal çağrı değil). Fallback ayrı bir model
 * çağrısı yapıyorsa kendi sınıfında yeni mantıksal çağrıdır ve ancak toplam tavanı aşmıyorsa yapılır.
 *
 * Şema değişikliği YOKTUR: sınıf `operation` adından türetilir (tek doğruluk kaynağı burası).
 */

export type BudgetClass = "chat" | "research" | "shadow" | "other";

/** Normal sohbet turunda kullanıcıya hizmet eden en çok mantıksal model çağrısı. */
export const CHAT_LOGICAL_CALL_CAP = 2;

const SHADOW_SUFFIX = ".shadow";

/** Gölge çağrının `operation` adı: asıl ad + `.shadow` (ayrı günlük tavan ve rapor). */
export function shadowOperation(operation: string): string {
  return operation.endsWith(SHADOW_SUFFIX) ? operation : `${operation}${SHADOW_SUFFIX}`;
}

export function budgetClassOf(operation: string): BudgetClass {
  if (operation.endsWith(SHADOW_SUFFIX)) return "shadow";
  if (operation === "chat_turn" || operation === "chat_analysis") return "chat";
  if (operation === "chat.research" || operation === "chat.research_search") return "research";
  return "other";
}

export interface UsageRow {
  operation: string;
  modelVersion?: string | null;
  units?: number | null;
  /** TRY mikro. */
  costMicros?: number | null;
  latencyMs?: number | null;
}

export interface ClassTotals {
  /** Kullanıcıya hizmet eden mantıksal çağrı (aynı işlemin retry'ları tek sayılır). */
  logical: number;
  /** Fiziksel istek satırı (retry dahil). */
  physical: number;
  tokens: number;
  costMicros: number;
  latencyMs: number;
}

export interface TurnAccounting {
  chat: ClassTotals;
  research: ClassTotals;
  shadow: ClassTotals;
  other: ClassTotals;
  /** Normal sohbet tavanı (2 mantıksal) aşıldı mı. */
  chatOverCap: boolean;
}

const empty = (): ClassTotals => ({
  logical: 0,
  physical: 0,
  tokens: 0,
  costMicros: 0,
  latencyMs: 0,
});

/**
 * Bir turun `api_usage` satırlarını sınıflara ayırır. Mantıksal çağrı = sınıf içindeki ayrı `operation`
 * sayısı (chat sınıfında en çok 2: chat_turn + chat_analysis); araştırma sınıfında araştırma koşusu TEK
 * mantıksal birimdir (içindeki plan/okuma/yazma çağrıları kendi bütçesinde fiziksel sayılır).
 */
export function accountTurn(rows: readonly UsageRow[]): TurnAccounting {
  const totals: Record<BudgetClass, ClassTotals> = {
    chat: empty(),
    research: empty(),
    shadow: empty(),
    other: empty(),
  };
  const operations: Record<BudgetClass, Set<string>> = {
    chat: new Set(),
    research: new Set(),
    shadow: new Set(),
    other: new Set(),
  };
  for (const row of rows) {
    const cls = budgetClassOf(row.operation);
    const t = totals[cls];
    t.physical += 1;
    t.tokens += row.units ?? 0;
    t.costMicros += row.costMicros ?? 0;
    t.latencyMs += row.latencyMs ?? 0;
    operations[cls].add(cls === "research" ? "research" : row.operation);
  }
  for (const cls of Object.keys(totals) as BudgetClass[]) {
    totals[cls].logical = operations[cls].size;
  }
  return { ...totals, chatOverCap: totals.chat.logical > CHAT_LOGICAL_CALL_CAP };
}

/** Karar kaydı için tek satırlık yapısal özet (kişisel veri yok). */
export function accountingLog(accounting: TurnAccounting): string {
  const part = (t: ClassTotals) => ({
    logical: t.logical,
    physical: t.physical,
    tokens: t.tokens,
    costMicros: t.costMicros,
  });
  return JSON.stringify({
    chat: part(accounting.chat),
    research: part(accounting.research),
    shadow: part(accounting.shadow),
    chatOverCap: accounting.chatOverCap,
  });
}
