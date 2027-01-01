/**
 * Sonuc snapshot'i (karar 0233). Bir gorunumun (`turn`, `sekme:sayfa`) aramasi BIR kez kosar ve
 * dogrulanmis katalog kartlariyla saklanir; render, cevap ve takip aksiyonlari bunu okur.
 *
 * Sonuc turleri ayri tutulur:
 * - `ok`: arama tamamlandi, sonuc var.
 * - `partial`: gecerli sonuc ELDE EDILDI ama bir asama kesildi (fallback butcesi).
 * - `no_results`: arama tamamlandi, gercek sifir.
 * - `timeout`: gecerli sonuc yok ve bir tarama kesildi (karar 0206: kesilmis bos sonuc gercek
 *   sifir degildir). `ready` YAZILMAZ: talep nedeniyle `failed` olur (karar 0346: `incomplete` |
 *   `search_timeout`) ve yalniz acik tekrar istegiyle, FARKLI bir stratejiyle yeniden aranir.
 * - `failed`: hata (`service_error`); yine `ready` yazilmaz.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { noteLeagueTurnResult } from "../league/store.ts";
import { isUnanswered, recordProductDemand } from "../search/demand.ts";
import { loadLexiconCached } from "../search/lexicon-cache.ts";
import type { SearchResultItem } from "../search/result-types.ts";
import type { SortMode } from "../search/types.ts";
import { COMPARISON_HISTORY } from "./compare-context.ts";
import type { SearchIntent } from "./contract.ts";
import { rerankByImage } from "./image-rerank.ts";
import { recordTurnMetric } from "./metrics.ts";
import { beginStage, progressContext } from "./progress.ts";
import { isSafeCompareEnabled } from "./safe-compare.ts";
import {
  CHAT_RESULT_LIMIT,
  type IntentSearchResult,
  IntentSearchTimeoutError,
  intentNotes,
  searchByIntent,
} from "./search-adapter.ts";
import { nextStrategy, type SearchFailure, type SearchFailureReason } from "./search-recovery.ts";
import {
  claimSearchView,
  completeViewSnapshot,
  ensureTurn,
  failSearchView,
  newViewClaimToken,
  readSnapshot,
  type SnapshotCard,
  type SnapshotData,
  type SnapshotItem,
  type SnapshotRow,
  viewKeyOf,
} from "./turn-store.ts";

/** Snapshot surum damgasi; arama hatti anlamli degisirse artirilir. */
export const SNAPSHOT_SEARCH_VERSION = "chat-search-2";

export function cardOf(item: SearchResultItem): SnapshotCard {
  return {
    publicId: item.publicId,
    slug: item.slug,
    title: item.title,
    primaryImageUrl: item.primaryImageUrl,
    brandName: item.brandName,
    categoryPath: item.categoryPath,
    inStock: item.inStock,
    offerCount: item.offerCount,
    merchantName: item.merchantName ?? null,
    listPriceInflated: item.listPriceInflated,
    currentPercentile: item.currentPercentile,
    merchantTrustScore: item.merchantTrustScore,
    ...(item.priceFromVariants ? { priceFromVariants: true } : {}),
    ...(item.foreignPrice ? { foreignPrice: { ...item.foreignPrice } } : {}),
  };
}

/** Stabil, sira bagimsiz niyet ozeti (surum damgasi; metin saklanmaz, yalniz ozet). */
export function intentHash(intent: SearchIntent): string {
  const canonical = JSON.stringify(intent, Object.keys(intent).sort());
  let h = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export type SnapshotOutcome = SnapshotData["outcome"];

/** Arama sonucunu sonuc turune cevirir (saf). */
export function classifySearchOutcome(result: IntentSearchResult): SnapshotOutcome {
  const hasItems = result.outcome.items.length > 0;
  const truncated = result.outcome.trace.truncated;
  if (!hasItems) return truncated ? "timeout" : "no_results";
  return truncated ? "partial" : "ok";
}

/** Arama sonucu -> snapshot verisi (saf). */
export function snapshotFromSearch(
  result: IntentSearchResult,
  intent: SearchIntent,
  sort: SortMode | null,
): SnapshotData {
  const items: SnapshotItem[] = result.outcome.items.map((item, index) => ({
    productId: item.productId,
    offerId: null,
    priceKurus: item.minPrice,
    currency: item.foreignPrice
      ? item.foreignPrice.currency
      : item.minPrice === null
        ? null
        : "TRY",
    rank: index + 1,
    card: cardOf(item),
  }));
  const stores = new Set(
    result.outcome.items.map((item) => item.merchantName ?? null).filter((m) => m !== null),
  );
  const outcome = classifySearchOutcome(result);
  return {
    versions: {
      search_version: SNAPSHOT_SEARCH_VERSION,
      intent_hash: intentHash(intent),
      sort: sort ?? null,
      stage: result.outcome.trace.stage,
      mode: result.outcome.mode,
      relaxed: result.relaxed,
      dropped_for_price: result.droppedForPrice,
      // Yalniz secenek sira numaralari; metin saklanmaz.
      ...(result.compareMissing?.length ? { compare_missing: result.compareMissing } : {}),
    },
    items,
    total: Math.max(result.outcome.total, items.length),
    totalKind: result.outcome.totalCapped
      ? "at_least"
      : result.outcome.trace.truncated
        ? "truncated"
        : "exact",
    storeCount: stores.size,
    outcome,
    priceObservedAt: new Date(),
  };
}

/** Snapshot'tan kart listesi (render). Skor ve eslesme bilgisi gosterim icin gerekmez. */
export function itemsFromSnapshot<T extends Pick<SnapshotRow, "items">>(
  snapshot: T,
): SearchResultItem[] {
  return snapshot.items.map((item) => ({
    productId: item.productId,
    publicId: item.card.publicId,
    slug: item.card.slug,
    title: item.card.title,
    primaryImageUrl: item.card.primaryImageUrl,
    minPrice: item.priceKurus,
    brandName: item.card.brandName,
    categoryPath: item.card.categoryPath,
    merchantTrustScore: item.card.merchantTrustScore,
    inStock: item.card.inStock,
    currentPercentile: item.card.currentPercentile,
    listPriceInflated: item.card.listPriceInflated,
    offerCount: item.card.offerCount,
    score: 0,
    merchantName: item.card.merchantName,
    ...(item.card.priceFromVariants ? { priceFromVariants: true } : {}),
    ...(item.card.foreignPrice ? { foreignPrice: { ...item.card.foreignPrice } } : {}),
  }));
}

export type ViewSnapshotResult =
  | { status: "ready"; snapshot: SnapshotRow; computed: boolean }
  /** Baska bir istek hesapliyor: arama KOSULMAZ, iskelet gosterilir. */
  | { status: "busy" }
  /** `computed`: bu istek aradi ve basarisiz oldu; false: onceki basarisizlik okundu, arama YOK. */
  | { status: "failed"; failure: SearchFailure; computed: boolean };

export interface ViewSnapshotInput {
  turnId: string;
  viewKey: string;
  intent: SearchIntent;
  sort?: SortMode;
  page?: number;
  pageSize?: number;
  semanticShadow?: boolean;
}

export interface ViewSnapshotDeps {
  search?: typeof searchByIntent;
  rerank?: typeof rerankByImage;
  token?: () => number;
  /**
   * Talep bizde ve arama baslamak uzereyken. Ucretli paralel isler YALNIZ `attempt === 1` iken
   * baslatilmalidir: tekrar deneme ikinci kez ucret odetmez (karar 0346).
   */
  onCompute?: (attempt: number) => void;
}

/** Turun kullanici mesaji ve oncekiler (en yeni once); yalniz arama hesaplanirken. */
async function turnUserMessages(db: Database, turnId: string): Promise<string[]> {
  const rows = await db.execute<{ content: string | null }>(sql`
    SELECT m.content FROM chat_turn t
      JOIN chat_message m
        ON m.conversation_id = t.conversation_id AND m.seq <= t.user_message_seq AND m.role = 'user'
     WHERE t.id = ${turnId}::uuid
     ORDER BY m.seq DESC LIMIT ${COMPARISON_HISTORY + 1}`);
  return rows.rows.map((row) => row.content ?? "");
}

/**
 * Gorunum snapshot'i: hazirsa okur; degilse talep eder, talep bizdeyse BIR kez arar ve yazar.
 * Talep baskasindaysa `busy` (arama yok). Yazilamazsa (talep devralindi) okunani doner.
 */
export async function ensureViewSnapshot(
  db: Database,
  input: ViewSnapshotInput,
  deps: ViewSnapshotDeps = {},
): Promise<ViewSnapshotResult> {
  const existing = await readSnapshot(db, input.turnId, input.viewKey);
  if (existing) return { status: "ready", snapshot: existing, computed: false };
  const token = (deps.token ?? newViewClaimToken)();
  const claim = await claimSearchView(db, input.turnId, input.viewKey, token);
  if (claim.status === "busy") return { status: "busy" };
  if (claim.status === "failed")
    return { status: "failed", failure: claim.failure, computed: false };
  if (claim.status === "ready") {
    const ready = await readSnapshot(db, input.turnId, input.viewKey);
    return ready ? { status: "ready", snapshot: ready, computed: false } : { status: "busy" };
  }
  const search = deps.search ?? searchByIntent;
  const failed = async (reason: SearchFailureReason): Promise<ViewSnapshotResult> => {
    await failSearchView(db, input.turnId, input.viewKey, token, reason);
    return {
      status: "failed",
      failure: { reason, attempt: claim.attempt, tried: claim.tried },
      computed: true,
    };
  };
  deps.onCompute?.(claim.attempt);
  let result: IntentSearchResult;
  // Karar 0374: yalnız gerçek hesaplamada görünür; hazır snapshot okumasında aşama yazılmaz.
  const endStage = beginStage(progressContext()?.searchStage ?? "catalog");
  try {
    const [message, ...earlier] = isSafeCompareEnabled()
      ? await turnUserMessages(db, input.turnId).catch(() => [])
      : [];
    result = await search(db, input.intent, {
      ...(message ? { comparisonMessage: message, comparisonEarlier: earlier } : {}),
      page: input.page ?? 1,
      pageSize: input.pageSize ?? CHAT_RESULT_LIMIT,
      ...(input.sort ? { sort: input.sort } : {}),
      ...(input.semanticShadow ? { semanticShadow: true } : {}),
      ...(claim.strategy === "standard" ? {} : { strategy: claim.strategy }),
    });
    // Karar 0341: yalniz ilk sayfa ve dengeli sira; bayrak kapaliyken I/O yok.
    if ((input.page ?? 1) === 1 && (!input.sort || input.sort === "balanced")) {
      result = await (deps.rerank ?? rerankByImage)(db, {
        turnId: input.turnId,
        intent: input.intent,
        result,
      });
    }
  } catch (error) {
    if (!(error instanceof IntentSearchTimeoutError))
      console.error("[sohbet] view search", error instanceof Error ? error.name : "unknown");
    return failed(error instanceof IntentSearchTimeoutError ? "search_timeout" : "service_error");
  } finally {
    endStage();
  }
  const data = snapshotFromSearch(result, input.intent, input.sort ?? null);
  if (data.outcome === "timeout")
    return failed(result.outcome.trace.exactCompleted === false ? "search_timeout" : "incomplete");
  // Karar 0389: beklenmez ve asla firlatmaz; sohbet cevabi gecikmez.
  if (isUnanswered(result.outcome) && (input.page ?? 1) === 1) {
    const { brand, query, exactQuery } = input.intent;
    const named =
      brand && !query.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${query}` : query;
    void recordProductDemand(db, exactQuery ?? named);
  }
  if (claim.attempt > 1) {
    data.versions.attempt = claim.attempt;
    data.versions.tried = claim.tried;
  }
  const completed = await completeViewSnapshot(db, input.turnId, input.viewKey, token, data);
  // Karar 0381: yalniz ilk sayfanin urunlu sonucu lig hareketi sayilabilir (kanca firlatmaz).
  if (completed && input.viewKey === viewKeyOf("secilen", 1) && data.items.length > 0) {
    await noteLeagueTurnResult(db, input.turnId);
  }
  const saved = await readSnapshot(db, input.turnId, input.viewKey);
  return saved ? { status: "ready", snapshot: saved, computed: true } : { status: "busy" };
}

const SEARCH_MODES = new Set(["results", "fallback", "empty"]);

/**
 * Snapshot -> mevcut sonuc blogu girdisi (`IntentSearchResult` bicimi). Render degismez; kartlar
 * canli katalog yerine snapshot'tan gelir. `notes` niyet + sozlukten yeniden hesaplanir (saf).
 */
export function searchResultFromSnapshot(
  snapshot: SnapshotRow,
  notes: IntentSearchResult["notes"],
): IntentSearchResult {
  const versions = snapshot.versions as Record<string, unknown>;
  const items = itemsFromSnapshot(snapshot);
  const rawMode = typeof versions.mode === "string" ? versions.mode : null;
  const mode = (
    rawMode && SEARCH_MODES.has(rawMode) ? rawMode : items.length > 0 ? "results" : "empty"
  ) as IntentSearchResult["outcome"]["mode"];
  const stage = (
    typeof versions.stage === "string" ? versions.stage : "exact"
  ) as IntentSearchResult["outcome"]["trace"]["stage"];
  const relaxed = (
    Array.isArray(versions.relaxed) ? versions.relaxed : []
  ) as IntentSearchResult["relaxed"];
  const dropped = typeof versions.dropped_for_price === "number" ? versions.dropped_for_price : 0;
  return {
    outcome: {
      mode,
      items: items.map((item) => ({
        ...item,
        match: { tier: "exact", score: 1, stage, relaxed: [], missing: [] },
      })),
      total: snapshot.total,
      ...(snapshot.totalKind === "at_least" ? { totalCapped: true } : {}),
      sort: (typeof versions.sort === "string"
        ? versions.sort
        : "balanced") as IntentSearchResult["outcome"]["sort"],
      trace: {
        queryNorm: "",
        provider: "snapshot",
        stage,
        stagesTried: [stage],
        mode,
        resultCount: items.length,
        fallbackReason: null,
        relaxed,
        latencyMs: 0,
        truncated: snapshot.outcome === "partial",
      },
    },
    droppedForPrice: dropped,
    notes,
    relaxed,
    ...(Array.isArray(versions.compare_missing)
      ? { compareMissing: versions.compare_missing as number[] }
      : {}),
  };
}

/** Suren arama en fazla bu kadar beklenir; arama ust sinirindan (45 sn) uzun olmali. */
export const TURN_SEARCH_MAX_WAIT_MS = 55_000;

export interface TurnSearchInput {
  conversationId: string;
  /** Sonuc blogunun asistan `search` mesajinin `seq` degeri; tur onceki kullanici mesajidir. */
  assistantSeq: number;
  /** Sekme anahtari (`secilen`, `firsat`, `eslesme`); gorunum anahtarinin on eki. */
  tab: string;
  page?: number;
  intent: SearchIntent;
  sort?: SortMode;
  semanticShadow?: boolean;
}

/** Sonuc blogunun gosterecegi basarisizlik (karar 0346); `still_running`: arama baska istekte suruyor. */
export class TurnSearchError extends Error {
  readonly reason: SearchFailureReason | "still_running";
  readonly canRetry: boolean;
  constructor(reason: SearchFailureReason | "still_running", canRetry: boolean) {
    super(`turn search ${reason}`);
    this.name = "TurnSearchError";
    this.reason = reason;
    this.canRetry = canRetry;
  }
}

export interface TurnSearchOptions extends ViewSnapshotDeps {
  /** Baskasi hesaplarken en fazla bekleme (ms); arama KOSULMAZ, yalniz okunur. */
  maxWaitMs?: number;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Sohbet sonuc blogunun verisi (karar 0233, `CHAT_TURN_V3`): turun gorunum snapshot'i hazirsa
 * okunur; degilse talep edilip BIR kez aranir. Baska istek hesapliyorsa arama yapilmaz, kisa
 * araliklarla hazir olmasi beklenir. Basarisizlik nedeniyle (`TurnSearchError`) firlatilir; onceden
 * basarisiz olmus gorunum arama KOSMADAN ayni nedeni verir. `computed` bu istegin aramayi kosup kosmadigidir.
 */
export async function loadTurnSearch(
  db: Database,
  input: TurnSearchInput,
  options: TurnSearchOptions = {},
): Promise<{ result: IntentSearchResult; computed: boolean; turnId: string }> {
  if (!Number.isInteger(input.assistantSeq) || input.assistantSeq < 2) {
    throw new Error("invalid assistant seq");
  }
  const turn = await ensureTurn(db, input.conversationId, input.assistantSeq - 1);
  const viewKey = viewKeyOf(input.tab, input.page ?? 1);
  const startedAt = performance.now();
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const deadline = Date.now() + Math.max(0, options.maxWaitMs ?? TURN_SEARCH_MAX_WAIT_MS);
  for (;;) {
    const res = await ensureViewSnapshot(
      db,
      {
        turnId: turn.id,
        viewKey,
        intent: input.intent,
        ...(input.sort ? { sort: input.sort } : {}),
        ...(input.page ? { page: input.page } : {}),
        ...(input.semanticShadow ? { semanticShadow: true } : {}),
      },
      options,
    );
    if (res.status === "ready") {
      if (res.computed) {
        // Karar 0244: aramayi bu istek kostu; ilk sonuca kadar gecen sure.
        await recordTurnMetric(db, {
          kind: "view",
          turnId: turn.id,
          route: input.tab,
          outcome: res.snapshot.outcome,
          stageMs: { search: Math.round(performance.now() - startedAt) },
        });
      }
      const lexicon = await loadLexiconCached(db);
      return {
        result: searchResultFromSnapshot(res.snapshot, intentNotes(input.intent, lexicon)),
        computed: res.computed,
        turnId: turn.id,
      };
    }
    if (res.status === "failed") {
      if (res.computed) {
        // Basarisizlik da olculur (once yalniz basarili aramalar yaziliyordu).
        await recordTurnMetric(db, {
          kind: "view",
          turnId: turn.id,
          route: input.tab,
          outcome: res.failure.reason,
          stageMs: { search: Math.round(performance.now() - startedAt) },
        });
      }
      throw new TurnSearchError(res.failure.reason, nextStrategy(res.failure) !== null);
    }
    if (Date.now() >= deadline) throw new TurnSearchError("still_running", false);
    await sleep(Math.max(50, options.pollMs ?? 400));
  }
}
