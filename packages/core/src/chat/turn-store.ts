/**
 * Sohbet tur kaydi deposu (karar 0233, migration 0128). Bayrak `CHAT_TURN_V3` arkasinda kullanilir.
 *
 * Fencing: turun HER yazimi `lease_epoch = $mine` kosulludur. Kirayi kaybeden worker'in yazimlari
 * 0 satir doner ve `lost` alir; cagiran durur. Devralma `lease_epoch + 1` yapar.
 *
 * Atomiklik: durum gecisi ile olay ayni islemde yazilir; `event_seq` tur satirindaki
 * `last_event_seq + 1` ile atanir (monoton, bosluksuz). Gecis kaybedilirse olay da yazilmaz.
 *
 * Checkpoint: model cagrisindan ONCE `beginModelCall` (sayaclar, tavan). Yanit gelince
 * `checkpointIntent` niyeti, olayi ve `api_usage`i tek islemde yazar. Kira kaybedilmisse yanit
 * kullanilmaz ama `api_usage` YINE yazilir (kural 9: maliyet kaybolmaz).
 *
 * Snapshot: arama baslamadan once `claimSnapshot` ile `computing` satiri talep edilir. Talep
 * edemeyen arama yapmaz. Tamamlama `computed_by_epoch = $mine` kosulludur. Unique kisit tek
 * basina eszamanli aramayi engellemez; talep satiri aramadan once yazilir.
 *
 * Sahiplik (konusma kullanicisi) bu modulde DENETLENMEZ; cagiran denetler.
 */
import { apiUsage, type Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import {
  failureFromVersions,
  nextStrategy,
  type SearchFailure,
  type SearchFailureReason,
  type SearchStrategy,
} from "./search-recovery.ts";

export const TURN_TERMINAL_STATES = ["done", "failed", "cancelled", "superseded"] as const;
export type TurnState =
  | "received"
  | "routed"
  | "interpreting"
  | "searching"
  | "results_ready"
  | "composing"
  | (typeof TURN_TERMINAL_STATES)[number];
export type TurnRoute =
  | "structured_action"
  | "clarify_answer"
  | "view_change"
  | "product_question"
  | "free_text"
  | "link";
export type TurnOutcome =
  | "ok"
  | "partial"
  | "no_results"
  | "timeout"
  | "failed"
  | "clarify"
  | "answered"
  | "cancelled"
  | "superseded";
export type TurnEventKind =
  | "stage"
  | "clarify"
  | "results"
  | "block"
  | "actions"
  | "partial_error"
  | "done";

/** Tur basina model cagrisi tavani: ilk cagri + checkpoint oncesi cokmede en fazla bir tekrar. */
export const MAX_MODEL_CALLS_PER_TURN = 2;
/** Olay payload ust siniri (migration CHECK 32 KB; kod daha erken reddeder). */
export const MAX_EVENT_PAYLOAD_BYTES = 16_384;

export interface TurnLease {
  turnId: string;
  epoch: number;
  owner: string;
}

export interface TurnEventInput {
  kind: TurnEventKind;
  payload?: Record<string, unknown>;
}

export interface TurnRow {
  id: string;
  conversationId: string;
  userMessageSeq: number;
  state: TurnState;
  route: TurnRoute | null;
  leaseEpoch: number;
  leaseUntil: Date | null;
  attempt: number;
  modelCalls: number;
  cancelRequested: boolean;
  intent: Record<string, unknown> | null;
  intentUsageId: number | null;
  lastEventSeq: number;
  outcome: TurnOutcome | null;
  finished: boolean;
}

type Tx = Database;

interface RawTurn extends Record<string, unknown> {
  id: string;
  conversation_id: string;
  user_message_seq: number;
  state: TurnState;
  route: TurnRoute | null;
  lease_epoch: string | number;
  lease_until: Date | string | null;
  attempt: number;
  model_calls: number;
  cancel_requested_at: Date | string | null;
  intent: Record<string, unknown> | null;
  intent_usage_id: string | number | null;
  last_event_seq: number;
  outcome: TurnOutcome | null;
  finished_at: Date | string | null;
}

function toTurn(row: RawTurn): TurnRow {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    userMessageSeq: Number(row.user_message_seq),
    state: row.state,
    route: row.route,
    leaseEpoch: Number(row.lease_epoch),
    leaseUntil: row.lease_until === null ? null : new Date(row.lease_until),
    attempt: Number(row.attempt),
    modelCalls: Number(row.model_calls),
    cancelRequested: row.cancel_requested_at !== null,
    intent: row.intent,
    intentUsageId: row.intent_usage_id === null ? null : Number(row.intent_usage_id),
    lastEventSeq: Number(row.last_event_seq),
    outcome: row.outcome,
    finished: row.finished_at !== null,
  };
}

function assertPayload(payload: Record<string, unknown> | undefined): string {
  const text = JSON.stringify(payload ?? {});
  if (Buffer.byteLength(text, "utf8") > MAX_EVENT_PAYLOAD_BYTES) {
    throw new Error("turn event payload too large");
  }
  return text;
}

const isTerminal = (state: TurnState): boolean =>
  (TURN_TERMINAL_STATES as readonly string[]).includes(state);

/** Kullanici mesaji icin turu olusturur ya da var olani doner (idempotent). */
export async function ensureTurn(
  db: Database,
  conversationId: string,
  userMessageSeq: number,
): Promise<TurnRow> {
  const inserted = await db.execute<RawTurn>(sql`
    INSERT INTO chat_turn (conversation_id, user_message_seq)
    VALUES (${conversationId}::uuid, ${userMessageSeq})
    ON CONFLICT (conversation_id, user_message_seq) DO NOTHING
    RETURNING *
  `);
  const row =
    inserted.rows[0] ??
    (
      await db.execute<RawTurn>(sql`
        SELECT * FROM chat_turn
        WHERE conversation_id = ${conversationId}::uuid AND user_message_seq = ${userMessageSeq}
      `)
    ).rows[0];
  if (!row) throw new Error("chat_turn could not be created");
  return toTurn(row);
}

export async function loadTurn(db: Database, turnId: string): Promise<TurnRow | null> {
  const result = await db.execute<RawTurn>(sql`SELECT * FROM chat_turn WHERE id = ${turnId}::uuid`);
  return result.rows[0] ? toTurn(result.rows[0]) : null;
}

/**
 * Kirayi alir: tur bitmemis ve kira bos ya da suresi dolmus olmali. Basarida `lease_epoch` bir
 * artar; onceki sahibin tum yazimlari bundan sonra reddedilir.
 */
export async function acquireTurnLease(
  db: Database,
  turnId: string,
  owner: string,
  leaseSeconds: number,
): Promise<TurnLease | null> {
  const result = await db.execute<{ lease_epoch: string | number }>(sql`
    UPDATE chat_turn
       SET lease_owner = ${owner.slice(0, 80)},
           lease_epoch = lease_epoch + 1,
           lease_until = now() + make_interval(secs => ${Math.max(1, Math.floor(leaseSeconds))}),
           updated_at = now()
     WHERE id = ${turnId}::uuid
       AND finished_at IS NULL
       AND (lease_until IS NULL OR lease_until < now())
     RETURNING lease_epoch
  `);
  const row = result.rows[0];
  return row ? { turnId, epoch: Number(row.lease_epoch), owner } : null;
}

/** Kirayi uzatir; kira kaybedilmisse false. */
export async function renewTurnLease(
  db: Database,
  lease: TurnLease,
  leaseSeconds: number,
): Promise<boolean> {
  const result = await db.execute(sql`
    UPDATE chat_turn
       SET lease_until = now() + make_interval(secs => ${Math.max(1, Math.floor(leaseSeconds))}),
           updated_at = now()
     WHERE id = ${lease.turnId}::uuid AND lease_epoch = ${lease.epoch} AND finished_at IS NULL
  `);
  return (result.rowCount ?? 0) === 1;
}

export interface TurnPatch {
  state?: TurnState;
  route?: TurnRoute;
  outcome?: TurnOutcome;
  intent?: Record<string, unknown>;
  intentUsageId?: number | null;
  assistantMessageSeq?: number;
}

export type FencedResult = { ok: true; eventSeq: number | null } | { ok: false; reason: "lost" };

/**
 * Fenced durum gecisi + (istege bagli) olay, tek islemde. Terminal duruma geciste `finished_at`
 * ve kira temizlenir. Kira kaybedilmisse hicbir sey yazilmaz.
 */
export async function transitionTurn(
  db: Database,
  lease: TurnLease,
  patch: TurnPatch,
  event?: TurnEventInput,
): Promise<FencedResult> {
  return db.transaction((tx) => fencedTransition(tx as unknown as Tx, lease, patch, event));
}

async function fencedTransition(
  tx: Tx,
  lease: TurnLease,
  patch: TurnPatch,
  event?: TurnEventInput,
): Promise<FencedResult> {
  const payload = event ? assertPayload(event.payload) : null;
  const terminal = patch.state !== undefined && isTerminal(patch.state);
  const sets = [sql`updated_at = now()`];
  if (patch.state !== undefined) sets.push(sql`state = ${patch.state}`);
  if (patch.route !== undefined) sets.push(sql`route = ${patch.route}`);
  if (patch.outcome !== undefined) sets.push(sql`outcome = ${patch.outcome}`);
  if (patch.intent !== undefined) sets.push(sql`intent = ${JSON.stringify(patch.intent)}::jsonb`);
  if (patch.intentUsageId !== undefined) sets.push(sql`intent_usage_id = ${patch.intentUsageId}`);
  if (patch.assistantMessageSeq !== undefined)
    sets.push(sql`assistant_message_seq = ${patch.assistantMessageSeq}`);
  if (event) sets.push(sql`last_event_seq = last_event_seq + 1`);
  if (terminal) sets.push(sql`finished_at = now()`, sql`lease_until = NULL`);
  const updated = await tx.execute<{ last_event_seq: number }>(sql`
    UPDATE chat_turn SET ${sql.join(sets, sql`, `)}
     WHERE id = ${lease.turnId}::uuid AND lease_epoch = ${lease.epoch} AND finished_at IS NULL
     RETURNING last_event_seq
  `);
  const row = updated.rows[0];
  if (!row) return { ok: false, reason: "lost" };
  if (!event) return { ok: true, eventSeq: null };
  const eventSeq = Number(row.last_event_seq);
  await tx.execute(sql`
    INSERT INTO chat_turn_event (turn_id, event_seq, kind, payload)
    VALUES (${lease.turnId}::uuid, ${eventSeq}, ${event.kind}, ${payload}::jsonb)
  `);
  return { ok: true, eventSeq };
}

/**
 * Model cagrisindan ONCE: `attempt` ve `model_calls` artar, durum `interpreting`. Tavan dolduysa
 * `cap` (cagri yapilmaz, deterministik geri dusus). Iptal istendiyse `cancelled`.
 */
export async function beginModelCall(
  db: Database,
  lease: TurnLease,
  maxCalls = MAX_MODEL_CALLS_PER_TURN,
): Promise<"ok" | "cap" | "cancelled" | "lost"> {
  const result = await db.execute<{ model_calls: number; cancelled: boolean }>(sql`
    UPDATE chat_turn
       SET attempt = attempt + 1,
           model_calls = model_calls + 1,
           state = 'interpreting',
           updated_at = now()
     WHERE id = ${lease.turnId}::uuid AND lease_epoch = ${lease.epoch} AND finished_at IS NULL
       AND model_calls < ${maxCalls} AND cancel_requested_at IS NULL
     RETURNING model_calls, FALSE AS cancelled
  `);
  if (result.rows[0]) return "ok";
  const turn = await loadTurn(db, lease.turnId);
  if (!turn || turn.finished || turn.leaseEpoch !== lease.epoch) return "lost";
  if (turn.cancelRequested) return "cancelled";
  return "cap";
}

export type UsageRow = Omit<typeof apiUsage.$inferInsert, "id" | "createdAt">;

/**
 * Model yaniti geldiginde: `api_usage` + niyet checkpoint'i + olay, TEK islemde. Kira kaybedilmisse
 * checkpoint ve olay yazilmaz ama `api_usage` yine yazilir; sonuc `lost`.
 */
export async function checkpointIntent(
  db: Database,
  lease: TurnLease,
  intent: Record<string, unknown>,
  usage: readonly UsageRow[],
  event?: TurnEventInput,
  nextState: TurnState = "routed",
): Promise<FencedResult & { usageId: number | null }> {
  return db.transaction(async (raw) => {
    const tx = raw as unknown as Tx;
    let usageId: number | null = null;
    if (usage.length > 0) {
      const inserted = await tx
        .insert(apiUsage)
        .values([...usage])
        .returning({ id: apiUsage.id });
      usageId = inserted.at(-1)?.id ?? null;
    }
    const result = await fencedTransition(
      tx,
      lease,
      { intent, intentUsageId: usageId, state: nextState },
      event,
    );
    return { ...result, usageId };
  });
}

/**
 * Kartin snapshot anindaki gosterim alanlari (katalog verisi, kisisel veri degil). Gecmis tur
 * bunlardan cizilir; katalog sonradan degisse de gecmis sessizce degismez.
 */
export interface SnapshotCard {
  publicId: string;
  slug: string;
  title: string;
  primaryImageUrl: string | null;
  brandName: string | null;
  categoryPath: string | null;
  inStock: boolean | null;
  offerCount: number;
  merchantName: string | null;
  listPriceInflated: boolean;
  currentPercentile: number | null;
  merchantTrustScore: number | null;
  priceFromVariants?: boolean;
  foreignPrice?: { originalMinor: number; currency: string; fxDate: string | null };
}

export interface SnapshotItem {
  productId: number;
  offerId: number | null;
  /** Kartta gosterilen tutar (TRY ya da kurla cevrilmis yaklasik TL), kurus; bilinmiyorsa null. */
  priceKurus: number | null;
  currency: string | null;
  rank: number;
  card: SnapshotCard;
}

export interface SnapshotData {
  versions: Record<string, unknown>;
  items: SnapshotItem[];
  total: number;
  totalKind: "exact" | "at_least" | "truncated";
  storeCount: number;
  outcome: "ok" | "partial" | "no_results" | "timeout" | "failed";
  priceObservedAt?: Date | null;
}

export interface SnapshotRow extends SnapshotData {
  turnId: string;
  viewKey: string;
  completedAt: Date;
}

const VIEW_KEY = /^[a-z_]{1,24}:[0-9]{1,4}$/;

export function viewKeyOf(tab: string, page: number): string {
  const key = `${tab}:${Math.max(1, Math.floor(page))}`;
  if (!VIEW_KEY.test(key)) throw new Error("invalid view key");
  return key;
}

export type ClaimResult = "claimed" | "ready" | "busy" | "lost";

/**
 * Snapshot talebi, aramadan ONCE. Tur satiri `FOR UPDATE` ile kilitlenir (devralma ile sirali);
 * kira bizde degilse `lost`. Satir yoksa `computing` olarak yazilir (`claimed`). Hazirsa `ready`.
 * Baska epoch'un `computing` talebi varsa ve o epoch artik gecerli degilse (devralinmis) talep
 * bize gecer; gecerli kira bizde oldugu icin eski epoch kesinlikle bayattir.
 */
export async function claimSnapshot(
  db: Database,
  lease: TurnLease,
  viewKey: string,
): Promise<ClaimResult> {
  if (!VIEW_KEY.test(viewKey)) throw new Error("invalid view key");
  return db.transaction(async (raw) => {
    const tx = raw as unknown as Tx;
    const owner = await tx.execute(sql`
      SELECT 1 FROM chat_turn
       WHERE id = ${lease.turnId}::uuid AND lease_epoch = ${lease.epoch} AND finished_at IS NULL
       FOR UPDATE
    `);
    if (owner.rows.length === 0) return "lost";
    const inserted = await tx.execute(sql`
      INSERT INTO chat_turn_result (turn_id, view_key, state, computed_by_epoch)
      VALUES (${lease.turnId}::uuid, ${viewKey}, 'computing', ${lease.epoch})
      ON CONFLICT (turn_id, view_key) DO NOTHING
      RETURNING 1
    `);
    if (inserted.rows.length === 1) return "claimed";
    const existing = await tx.execute<{ state: string; computed_by_epoch: string | number }>(sql`
      SELECT state, computed_by_epoch FROM chat_turn_result
       WHERE turn_id = ${lease.turnId}::uuid AND view_key = ${viewKey}
       FOR UPDATE
    `);
    const row = existing.rows[0];
    if (!row) return "busy";
    if (row.state === "ready") return "ready";
    if (row.state === "computing" && Number(row.computed_by_epoch) === lease.epoch)
      return "claimed";
    // Bayat talep (eski epoch) ya da basarisiz snapshot: yeni epoch ile yeniden talep.
    await tx.execute(sql`
      UPDATE chat_turn_result
         SET state = 'computing', computed_by_epoch = ${lease.epoch}, claimed_at = now(),
             items = NULL, total = NULL, total_kind = NULL, store_count = NULL, outcome = NULL,
             completed_at = NULL
       WHERE turn_id = ${lease.turnId}::uuid AND view_key = ${viewKey} AND state <> 'ready'
    `);
    return "claimed";
  });
}

/** Kirasiz gorunum talebi belirteci: kira epoch'lariyla (kucuk sayilar) cakismaz. */
export function newViewClaimToken(random: () => number = Math.random): number {
  return 2 ** 40 + Math.floor(random() * (2 ** 52 - 2 ** 40));
}

/** Kirasiz gorunum talebinin bayat sayilma suresi (sn); arama ust sinirindan uzun olmali. */
export const VIEW_CLAIM_STALE_SECONDS = 90;

/**
 * Tur bittikten sonraki gorunumler (baska sekme, sonraki sayfa) icin talep. Tur kirasi
 * kullanilmaz; talep rastgele `token` ile yapilir. Baska istegin `computing` talebi ancak
 * `claimed_at` + `staleAfterSeconds` gecince devralinir; o zamana kadar `busy` (iskelet).
 */
export async function claimViewSnapshot(
  db: Database,
  turnId: string,
  viewKey: string,
  token: number,
  staleAfterSeconds = VIEW_CLAIM_STALE_SECONDS,
): Promise<Exclude<ClaimResult, "lost">> {
  if (!VIEW_KEY.test(viewKey)) throw new Error("invalid view key");
  return db.transaction(async (raw) => {
    const tx = raw as unknown as Tx;
    const inserted = await tx.execute(sql`
      INSERT INTO chat_turn_result (turn_id, view_key, state, computed_by_epoch)
      VALUES (${turnId}::uuid, ${viewKey}, 'computing', ${token})
      ON CONFLICT (turn_id, view_key) DO NOTHING
      RETURNING 1
    `);
    if (inserted.rows.length === 1) return "claimed";
    const existing = await tx.execute<{
      state: string;
      computed_by_epoch: string | number;
      stale: boolean;
    }>(sql`
      SELECT state, computed_by_epoch,
             claimed_at < now() - make_interval(secs => ${Math.max(1, staleAfterSeconds)}) AS stale
        FROM chat_turn_result
       WHERE turn_id = ${turnId}::uuid AND view_key = ${viewKey}
       FOR UPDATE
    `);
    const row = existing.rows[0];
    if (!row) return "busy";
    if (row.state === "ready") return "ready";
    if (row.state === "computing" && Number(row.computed_by_epoch) === token) return "claimed";
    if (row.state === "computing" && !row.stale) return "busy";
    await tx.execute(sql`
      UPDATE chat_turn_result
         SET state = 'computing', computed_by_epoch = ${token}, claimed_at = now(),
             items = NULL, total = NULL, total_kind = NULL, store_count = NULL, outcome = NULL,
             completed_at = NULL
       WHERE turn_id = ${turnId}::uuid AND view_key = ${viewKey} AND state <> 'ready'
    `);
    return "claimed";
  });
}

export type SearchViewClaim =
  | { status: "claimed"; attempt: number; strategy: SearchStrategy; tried: SearchStrategy[] }
  | { status: "ready" }
  | { status: "busy" }
  /** Karar 0346: basarisiz gorunum kendiliginden yeniden ARANMAZ; yalniz acik tekrar istegi acar. */
  | { status: "failed"; failure: SearchFailure };

/**
 * Sonuc aramasinin talebi (karar 0346). `claimViewSnapshot`tan farki: `failed` satir kalicidir;
 * sayfa yenileme, baska sekme ya da eski blok onu yeniden talep EDEMEZ. Talep yalniz (a) ilk aramada,
 * (b) `requestSearchRetry` isaretinde, (c) yarida kalmis bayat talepte verilir. Satir kilidi altinda
 * karar verildigi icin es zamanli isteklerden yalniz biri arar; deneme sayisi satirda tutulur.
 */
export async function claimSearchView(
  db: Database,
  turnId: string,
  viewKey: string,
  token: number,
  staleAfterSeconds = VIEW_CLAIM_STALE_SECONDS,
): Promise<SearchViewClaim> {
  if (!VIEW_KEY.test(viewKey)) throw new Error("invalid view key");
  return db.transaction(async (raw): Promise<SearchViewClaim> => {
    const tx = raw as unknown as Tx;
    const first = { attempt: 1, tried: ["standard"] };
    const inserted = await tx.execute(sql`
      INSERT INTO chat_turn_result (turn_id, view_key, state, computed_by_epoch, versions)
      VALUES (${turnId}::uuid, ${viewKey}, 'computing', ${token}, ${JSON.stringify(first)}::jsonb)
      ON CONFLICT (turn_id, view_key) DO NOTHING
      RETURNING 1
    `);
    if (inserted.rows.length === 1)
      return { status: "claimed", attempt: 1, strategy: "standard", tried: ["standard"] };
    const existing = await tx.execute<{
      state: string;
      versions: Record<string, unknown> | null;
      stale: boolean;
    }>(sql`
      SELECT state, versions,
             claimed_at < now() - make_interval(secs => ${Math.max(1, staleAfterSeconds)}) AS stale
        FROM chat_turn_result
       WHERE turn_id = ${turnId}::uuid AND view_key = ${viewKey}
       FOR UPDATE
    `);
    const row = existing.rows[0];
    if (!row) return { status: "busy" };
    if (row.state === "ready") return { status: "ready" };
    const previous = failureFromVersions(row.versions);
    if (row.state === "computing" && !row.stale) return { status: "busy" };
    // Yarida kalan (surec coktu) arama servis hatasi sayilir ve deneme hakkindan duser.
    const failure: SearchFailure =
      row.state === "computing" ? { ...previous, reason: "service_error" } : previous;
    const strategy =
      row.state === "computing" || row.versions?.retry === true ? nextStrategy(failure) : null;
    if (strategy === null) {
      if (row.state === "computing") {
        await tx.execute(sql`
          UPDATE chat_turn_result
             SET state = 'failed', outcome = 'failed', completed_at = now(),
                 versions = versions || '{"failure":"service_error"}'::jsonb
           WHERE turn_id = ${turnId}::uuid AND view_key = ${viewKey}
        `);
      }
      return { status: "failed", failure };
    }
    const attempt = failure.attempt + 1;
    const tried = [...failure.tried, strategy];
    await tx.execute(sql`
      UPDATE chat_turn_result
         SET state = 'computing', computed_by_epoch = ${token}, claimed_at = now(),
             versions = ${JSON.stringify({ attempt, tried })}::jsonb,
             items = NULL, total = NULL, total_kind = NULL, store_count = NULL, outcome = NULL,
             completed_at = NULL
       WHERE turn_id = ${turnId}::uuid AND view_key = ${viewKey}
    `);
    return { status: "claimed", attempt, strategy, tried };
  });
}

/** Arama talebini nedeniyle basarisiz isaretler; talep bu belirtecteyse true. Metin yazilmaz. */
export async function failSearchView(
  db: Database,
  turnId: string,
  viewKey: string,
  token: number,
  reason: SearchFailureReason,
): Promise<boolean> {
  const result = await db.execute(sql`
    UPDATE chat_turn_result
       SET state = 'failed', completed_at = now(),
           outcome = ${reason === "service_error" ? "failed" : "timeout"},
           versions = versions || ${JSON.stringify({ failure: reason })}::jsonb
     WHERE turn_id = ${turnId}::uuid AND view_key = ${viewKey}
       AND state = 'computing' AND computed_by_epoch = ${token}
  `);
  return (result.rowCount ?? 0) === 1;
}

export type SearchRetryStatus =
  | "requested"
  /** Tekrar zaten istendi, suruyor ya da sonuc hazir: ikinci tiklama yeni arama uretmez. */
  | "already"
  | "exhausted"
  | "not_found";

/**
 * Kullanicinin "Tekrar dene" istegi. Sahiplik WHERE'dedir. Arama burada KOSMAZ: satir isaretlenir,
 * sonraki render talep eder. Cift tiklama ve iki sekme ayni satir kilidinden gecer.
 */
export async function requestSearchRetry(
  db: Database,
  input: { userId: number; conversationId: string; messageSeq: number; tab: string },
): Promise<SearchRetryStatus> {
  const viewKey = viewKeyOf(input.tab, 1);
  return db.transaction(async (raw): Promise<SearchRetryStatus> => {
    const tx = raw as unknown as Tx;
    const found = await tx.execute<{
      turn_id: string;
      state: string;
      versions: Record<string, unknown> | null;
    }>(sql`
      SELECT r.turn_id, r.state, r.versions
        FROM chat_turn_result r
        JOIN chat_turn t ON t.id = r.turn_id
        JOIN conversation c ON c.id = t.conversation_id
       WHERE c.id = ${input.conversationId}::uuid AND c.user_id = ${input.userId}
         AND t.user_message_seq = ${input.messageSeq - 1} AND r.view_key = ${viewKey}
       FOR UPDATE OF r
    `);
    const row = found.rows[0];
    if (!row) return "not_found";
    if (row.state !== "failed" || row.versions?.retry === true) return "already";
    if (nextStrategy(failureFromVersions(row.versions)) === null) return "exhausted";
    await tx.execute(sql`
      UPDATE chat_turn_result SET versions = versions || '{"retry":true}'::jsonb
       WHERE turn_id = ${row.turn_id}::uuid AND view_key = ${viewKey}
    `);
    return "requested";
  });
}

function readyAssignments(data: SnapshotData) {
  return sql`state = 'ready',
           versions = ${JSON.stringify(data.versions)}::jsonb,
           items = ${JSON.stringify(data.items)}::jsonb,
           total = ${data.total},
           total_kind = ${data.totalKind},
           store_count = ${data.storeCount},
           outcome = ${data.outcome},
           price_observed_at = ${data.priceObservedAt ?? null},
           completed_at = now()`;
}

/** Snapshot'i tamamlar; talep bizde ve kira gecerliyse true. */
export async function completeSnapshot(
  db: Database,
  lease: TurnLease,
  viewKey: string,
  data: SnapshotData,
): Promise<boolean> {
  const result = await db.execute(sql`
    UPDATE chat_turn_result r
       SET ${readyAssignments(data)}
      FROM chat_turn t
     WHERE r.turn_id = ${lease.turnId}::uuid AND r.view_key = ${viewKey}
       AND r.state = 'computing' AND r.computed_by_epoch = ${lease.epoch}
       AND t.id = r.turn_id AND t.lease_epoch = ${lease.epoch} AND t.finished_at IS NULL
  `);
  return (result.rowCount ?? 0) === 1;
}

/** Kirasiz gorunum talebini tamamlar; talep hala bu belirtecteyse true. */
export async function completeViewSnapshot(
  db: Database,
  turnId: string,
  viewKey: string,
  token: number,
  data: SnapshotData,
): Promise<boolean> {
  const result = await db.execute(sql`
    UPDATE chat_turn_result
       SET ${readyAssignments(data)}
     WHERE turn_id = ${turnId}::uuid AND view_key = ${viewKey}
       AND state = 'computing' AND computed_by_epoch = ${token}
  `);
  return (result.rowCount ?? 0) === 1;
}

/** Kirasiz gorunum talebini basarisiz isaretler; talep bu belirtecteyse true. */
export async function failViewSnapshot(
  db: Database,
  turnId: string,
  viewKey: string,
  token: number,
): Promise<boolean> {
  const result = await db.execute(sql`
    UPDATE chat_turn_result SET state = 'failed', completed_at = now()
     WHERE turn_id = ${turnId}::uuid AND view_key = ${viewKey}
       AND state = 'computing' AND computed_by_epoch = ${token}
  `);
  return (result.rowCount ?? 0) === 1;
}

/** Talebi basarisiz isaretler (yeniden talep edilebilir); talep bizdeyse true. */
export async function failSnapshot(
  db: Database,
  lease: TurnLease,
  viewKey: string,
): Promise<boolean> {
  const result = await db.execute(sql`
    UPDATE chat_turn_result
       SET state = 'failed', completed_at = now()
     WHERE turn_id = ${lease.turnId}::uuid AND view_key = ${viewKey}
       AND state = 'computing' AND computed_by_epoch = ${lease.epoch}
  `);
  return (result.rowCount ?? 0) === 1;
}

/** Yalniz `ready` snapshot okunur; render aramayi kendisi KOSMAZ. */
export async function readSnapshot(
  db: Database,
  turnId: string,
  viewKey: string,
): Promise<SnapshotRow | null> {
  const result = await db.execute<{
    versions: Record<string, unknown>;
    items: SnapshotItem[];
    total: number;
    total_kind: SnapshotData["totalKind"];
    store_count: number;
    outcome: SnapshotData["outcome"];
    price_observed_at: Date | string | null;
    completed_at: Date | string;
  }>(sql`
    SELECT versions, items, total, total_kind, store_count, outcome, price_observed_at, completed_at
      FROM chat_turn_result
     WHERE turn_id = ${turnId}::uuid AND view_key = ${viewKey} AND state = 'ready'
  `);
  const row = result.rows[0];
  if (!row) return null;
  return {
    turnId,
    viewKey,
    versions: row.versions,
    items: row.items,
    total: Number(row.total),
    totalKind: row.total_kind,
    storeCount: Number(row.store_count),
    outcome: row.outcome,
    priceObservedAt: row.price_observed_at === null ? null : new Date(row.price_observed_at),
    completedAt: new Date(row.completed_at),
  };
}

export interface TurnEventRow {
  eventSeq: number;
  kind: TurnEventKind;
  payload: Record<string, unknown>;
}

/** `afterSeq`ten sonraki olaylar, sirali. */
export async function readTurnEvents(
  db: Database,
  turnId: string,
  afterSeq: number,
  limit = 100,
): Promise<TurnEventRow[]> {
  const result = await db.execute<{
    event_seq: number;
    kind: TurnEventKind;
    payload: Record<string, unknown>;
  }>(sql`
    SELECT event_seq, kind, payload FROM chat_turn_event
     WHERE turn_id = ${turnId}::uuid AND event_seq > ${Math.max(0, Math.floor(afterSeq))}
     ORDER BY event_seq
     LIMIT ${Math.min(500, Math.max(1, Math.floor(limit)))}
  `);
  return result.rows.map((row) => ({
    eventSeq: Number(row.event_seq),
    kind: row.kind,
    payload: row.payload,
  }));
}

/** Iptal istegi (kira gerekmez); calisan worker bir sonraki asama sinirinda durur. */
export async function requestTurnCancel(db: Database, turnId: string): Promise<boolean> {
  const result = await db.execute(sql`
    UPDATE chat_turn SET cancel_requested_at = COALESCE(cancel_requested_at, now()), updated_at = now()
     WHERE id = ${turnId}::uuid AND finished_at IS NULL
  `);
  return (result.rowCount ?? 0) === 1;
}

/**
 * Ayni konusmanin bitmemis ESKI turlarini `superseded` yapar (yeni kullanici mesaji geldi).
 * Kirasiz yazim: eski worker'in sonraki fenced yazimlari `finished_at` kosulu yuzunden 0 satir doner.
 */
export async function supersedeOlderTurns(
  db: Database,
  conversationId: string,
  newUserMessageSeq: number,
): Promise<number> {
  const result = await db.execute(sql`
    UPDATE chat_turn
       SET state = 'superseded', outcome = 'superseded', finished_at = now(), lease_until = NULL,
           updated_at = now()
     WHERE conversation_id = ${conversationId}::uuid AND user_message_seq < ${newUserMessageSeq}
       AND finished_at IS NULL
  `);
  return result.rowCount ?? 0;
}

export interface SweepResult {
  orphansFailed: number;
  eventsDeleted: number;
}

/**
 * Kurtarma supurucusu: kirasi dolmus ve `orphanAfterMinutes`ten eski acik turlari `failed`
 * yapar; `eventRetentionDays`ten eski biten turlarin olaylarini siler (olay dogruluk kaynagi degil).
 */
export async function sweepTurns(
  db: Database,
  options: { orphanAfterMinutes?: number; eventRetentionDays?: number; limit?: number } = {},
): Promise<SweepResult> {
  const orphanMinutes = Math.max(1, Math.floor(options.orphanAfterMinutes ?? 10));
  const retentionDays = Math.max(1, Math.floor(options.eventRetentionDays ?? 7));
  const limit = Math.min(10_000, Math.max(1, Math.floor(options.limit ?? 1000)));
  const orphans = await db.execute(sql`
    UPDATE chat_turn
       SET state = 'failed', outcome = 'failed', finished_at = now(), lease_until = NULL,
           updated_at = now()
     WHERE id IN (
       SELECT id FROM chat_turn
        WHERE finished_at IS NULL
          AND (lease_until IS NULL OR lease_until < now())
          AND created_at < now() - make_interval(mins => ${orphanMinutes})
        LIMIT ${limit}
     )
  `);
  const events = await db.execute(sql`
    DELETE FROM chat_turn_event
     WHERE turn_id IN (
       SELECT id FROM chat_turn
        WHERE finished_at IS NOT NULL
          AND finished_at < now() - make_interval(days => ${retentionDays})
        LIMIT ${limit}
     )
  `);
  return { orphansFailed: orphans.rowCount ?? 0, eventsDeleted: events.rowCount ?? 0 };
}

/**
 * Plan F5 (SSE): konusmanin en son turu, yalniz sahibine. Akis yalnizca bu turun olaylarini okur.
 */
export async function latestTurnIdForUser(
  db: Database,
  input: { userId: number; conversationId: string; userMessageSeq?: number },
): Promise<string | null> {
  const seq = input.userMessageSeq;
  const result = await db.execute<{ id: string }>(sql`
    SELECT t.id FROM chat_turn t JOIN conversation c ON c.id = t.conversation_id
     WHERE c.id = ${input.conversationId}::uuid AND c.user_id = ${input.userId}
       ${seq === undefined ? sql`` : sql`AND t.user_message_seq = ${seq}`}
     ORDER BY t.user_message_seq DESC LIMIT 1
  `);
  return result.rows[0]?.id ?? null;
}

/** Plan F5 (karar 0247): sohbet olay akisi bayragi (varsayilan kapali). */
export function isChatSseEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.CHAT_SSE?.trim() === "on";
}
