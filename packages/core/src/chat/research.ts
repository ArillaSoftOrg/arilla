/**
 * Sohbet içi araştırmanın yaşam döngüsü (karar 0273). Tur hemen kapanır; koşu `research_run`
 * satırı olarak kuyruklanır, web süreci `executeResearch` ile yürütür, adımlar `research_event`e yazılır.
 * Motor `../research/` içindedir; burada yalnız tetikleme, kayıt, bütçe ve maliyet izi vardır.
 */

import { apiUsage, type Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { noteLeagueResearchRun } from "../league/store.ts";
import type { LlmCall } from "../llm/client.ts";
import { GeminiClient } from "../llm/gemini.ts";
import { LLM_COST_FX_ENV, llmCallCostMicros, parseFxMicros } from "../llm/pricing.ts";
import { RESEARCH_DAILY_CAP_USD_MICROS, type SpendLedger } from "../research/budget.ts";
import { directiveFromMove } from "../research/director.ts";
import { type ResearchDeps, runResearch } from "../research/engine.ts";
import { createPageReader } from "../research/page.ts";
import { linkupProvider, perplexityProvider, type SearchProvider } from "../research/providers.ts";
import type {
  Claim,
  Directive,
  ResearchConstraints,
  ResearchEvent,
  ResearchFocus,
  ResearchReport,
  Source,
} from "../research/types.ts";
import type { SearchResultItem } from "../search/result-types.ts";
import { cardsForProducts } from "../search/search.ts";
import { type TypeFit, typeFit } from "../search/type-fit.ts";
import { queryTypeFit } from "../search/type-fit-profile.ts";
import { advisorItemsOf } from "./advise-shown.ts";
import { adviseList, advisorText, isChatAdvisorEnabled } from "./analysis.ts";
import type { SearchIntent } from "./contract.ts";
import { emptyIntent } from "./intent.ts";
import type { ChatLinkPayload } from "./link.ts";
import { type ChatLinkSearchResults, getChatLinkView, loadChatLinkResults } from "./link-view.ts";
import { rankResearchProducts } from "./research-match.ts";
import { titleCondition } from "./safe-compare.ts";
import { searchByIntent } from "./search-adapter.ts";

type Env = Readonly<Record<string, string | undefined>>;
type Executor = Pick<Database, "execute">;

export const RESEARCH_OPERATION = "chat.research";
export const RESEARCH_SEARCH_OPERATION = "chat.research_search";
/** Motorun kesin süre sınırından (70 sn) uzun: dolarsa koşu çökmüş sayılır. */
const LEASE_SECONDS = 120;
const CANCEL_POLL_MS = 1500;
/** Hic izlenmeyen kosu saatler sonra baslayip para harcamasin. */
const QUEUE_TTL_MINUTES = 10;

/** `CHAT_RESEARCH=true` + izin listesi; üretimde ayrıca `RESEARCH_LEGAL_APPROVED=true`. */
export function isChatResearchEnabled(userId: number, env: Env = process.env): boolean {
  if (env.CHAT_RESEARCH?.trim() !== "true") return false;
  if (env.NODE_ENV === "production" && env.RESEARCH_LEGAL_APPROVED?.trim() !== "true") return false;
  const users = (env.CHAT_RESEARCH_USERS ?? "").split(",").map((part) => part.trim());
  return users.includes("*") || users.includes(String(userId));
}

/** Aydınlatma metni özelliğin hukuk onayıyla birlikte yayımlanır. */
export function isResearchDisclosed(env: Env = process.env): boolean {
  return env.RESEARCH_LEGAL_APPROVED?.trim() === "true";
}

/** Kanıt araştırması istendi ama belirli bir model adı yok. */
const isOpenEvidence = (decided: ResearchDecision): boolean =>
  decided.focus === "evidence" && (decided.models?.length ?? 0) === 0;

/** Turda verilen araştırma kararı (karar 0312, 0348): motor yeniden karar vermez. */
export interface ResearchDecision {
  depth: "light" | "full";
  reason: string;
  focus?: ResearchFocus;
  reference?: string;
  models?: string[];
  criteria?: string[];
  queries?: string[];
  constraints?: ResearchConstraints;
  /** Karar 0344: araştırma, ürün göstermenin soruya yarayıp yaramadığına da karar verir. */
  assessProducts?: boolean;
}

/** Arama niyetindeki koşullar: araştırma ve ürün kartları aynı koşullara uyar. */
export function constraintsOfIntent(intent: SearchIntent | null): ResearchConstraints {
  return {
    category: intent?.category ?? null,
    brands: intent?.brand ? [intent.brand] : [],
    budgetMin: intent?.priceMin ?? null,
    budgetMax: intent?.priceMax ?? null,
    requirements: intent
      ? [
          ...intent.colors,
          ...(intent.size ? [`beden/numara ${intent.size}`] : []),
          ...Object.values(intent.attributes),
          ...intent.excludeBrands.map((brand) => `${brand} markası istemiyor`),
        ]
      : [],
  };
}

export async function queueResearchRun(
  db: Executor,
  input: {
    userId: number;
    conversationId: string;
    userSeq: number;
    assistantSeq: number;
    question: string;
    floor: "full" | null;
    decided?: ResearchDecision | null;
  },
): Promise<void> {
  const plan = input.decided ? JSON.stringify({ decided: input.decided }) : null;
  await db.execute(sql`
    INSERT INTO research_run
      (conversation_id, user_id, user_message_seq, assistant_seq, question, floor, plan)
    VALUES (${input.conversationId}::uuid, ${input.userId}, ${input.userSeq}, ${input.assistantSeq},
            ${input.question}, ${input.floor}, ${plan}::jsonb)
    ON CONFLICT (conversation_id, user_message_seq) DO NOTHING
  `);
}

export type ResearchStatus =
  | "queued"
  | "running"
  | "done"
  | "clarify"
  | "skipped"
  | "failed"
  | "cancelled";

export interface ResearchRunView {
  assistantSeq: number;
  status: ResearchStatus;
  question: string;
  intro: string;
  criteria: string[];
  entities: string[];
  /** Turda söylenen cümle mesajın kendisidir; boşsa eski koşu. */
  reply: string;
  /** Kullanıcının koşulları: katalog kartları bunlara uyar. */
  constraints: ResearchConstraints | null;
  report: ResearchReport | null;
  /** Rapor cümlelerinin dayandığı bilgiler (kaynak numarası için). */
  claims: Claim[];
  clarify: string | null;
  failure: string | null;
  /** Gerçekten yapılan aramalar ve okunan kaynaklar (tamamlanınca da gösterilir). */
  steps: { queries: string[]; sources: { domain: string; title: string; tier: string }[] };
  /** Karar 0348: yayımlanan cevap bölümleri, okunduğu sırayla ve birebir. Eski koşularda boş. */
  texts: string[];
  /** Karar 0348: ürün adı → katalog kimlikleri; adı olmayan ürüne henüz bakılmamıştır. */
  products: Record<string, number[]>;
}

interface RunRow extends Record<string, unknown> {
  id: string;
  assistant_seq: number;
  status: ResearchStatus;
  question: string;
  floor: "full" | null;
  plan: {
    intro?: string;
    criteria?: string[];
    entities?: string[];
    reply?: string;
    constraints?: ResearchConstraints;
    directive?: Directive;
    decided?: ResearchDecision;
    products?: Record<string, number[]>;
  } | null;
  claims: Claim[] | null;
  report: ResearchReport | null;
  clarify: string | null;
  failure: string | null;
  user_id: string;
}

const view = (row: RunRow): ResearchRunView => ({
  assistantSeq: row.assistant_seq,
  status: row.status,
  question: row.question,
  intro: row.plan?.intro ?? "",
  criteria: row.plan?.criteria ?? [],
  entities: row.plan?.entities ?? [],
  reply: row.plan?.reply ?? "",
  constraints: row.plan?.constraints ?? row.plan?.decided?.constraints ?? null,
  report: row.report,
  claims: row.claims ?? [],
  clarify: row.clarify,
  failure: row.failure,
  steps: { queries: [], sources: [] },
  texts: [],
  products: row.plan?.products ?? {},
});

/** Sahiplik sorguda. Tablo henüz yoksa (kod migration'dan önce) boş döner. */
export async function loadResearchRuns(
  db: Executor,
  input: { userId: number; conversationId: string },
): Promise<ResearchRunView[]> {
  const { rows } = await db.execute<RunRow>(sql`
    SELECT * FROM research_run
     WHERE conversation_id = ${input.conversationId}::uuid AND user_id = ${input.userId}
     ORDER BY assistant_seq
  `);
  if (rows.length === 0) return [];
  const events = await db.execute<{
    run_id: string;
    kind: string;
    payload: Record<string, string>;
  }>(sql`
    SELECT e.run_id, e.kind, e.payload FROM research_event e
      JOIN research_run r ON r.id = e.run_id
     WHERE r.conversation_id = ${input.conversationId}::uuid AND r.user_id = ${input.userId}
       AND e.kind IN ('query', 'source_read', 'text')
     ORDER BY e.run_id, e.event_seq
  `);
  return rows.map((row) => {
    const own = events.rows.filter((e) => e.run_id === row.id);
    return {
      ...view(row),
      texts: own.flatMap((e) => (e.kind === "text" && e.payload.text ? [e.payload.text] : [])),
      steps: {
        queries: own.flatMap((e) => (e.kind === "query" ? [e.payload.query ?? ""] : [])),
        sources: own.flatMap((e) =>
          e.kind === "source_read"
            ? [
                {
                  domain: e.payload.domain ?? "",
                  title: e.payload.title ?? "",
                  tier: e.payload.tier ?? "other",
                },
              ]
            : [],
        ),
      },
    };
  });
}

export interface ResearchProgress {
  status: ResearchStatus;
  events: { seq: number; kind: string; payload: Record<string, unknown> }[];
}

export async function readResearchProgress(
  db: Executor,
  input: { userId: number; conversationId: string; assistantSeq: number },
): Promise<ResearchProgress | null> {
  // Süresi dolan kira: süreç ölmüş. Yeniden çalıştırılmaz (ikinci kez ücret), başarısız sayılır.
  await db.execute(sql`
    UPDATE research_run SET status = 'failed', failure = 'interrupted', finished_at = now()
     WHERE conversation_id = ${input.conversationId}::uuid AND status = 'running'
       AND lease_until < now()
  `);
  await db.execute(sql`
    UPDATE research_run SET status = 'failed', failure = 'expired', finished_at = now()
     WHERE conversation_id = ${input.conversationId}::uuid AND status = 'queued'
       AND created_at < now() - make_interval(mins => ${QUEUE_TTL_MINUTES})
  `);
  const { rows } = await db.execute<{ id: string; status: ResearchStatus }>(sql`
    SELECT id, status FROM research_run
     WHERE conversation_id = ${input.conversationId}::uuid AND user_id = ${input.userId}
       AND assistant_seq = ${input.assistantSeq}
  `);
  const run = rows[0];
  if (!run) return null;
  const events = await db.execute<{ event_seq: number; kind: string; payload: object }>(sql`
    SELECT event_seq, kind, payload FROM research_event
     WHERE run_id = ${run.id}::uuid ORDER BY event_seq LIMIT 100
  `);
  return {
    status: run.status,
    events: events.rows.map((e) => ({
      seq: e.event_seq,
      kind: e.kind,
      payload: e.payload as Record<string, unknown>,
    })),
  };
}

/** Kullanıcının "Durdur" isteği. Yürüyen koşu bir sonraki adımdan önce bırakır. */
export async function cancelResearch(
  db: Executor,
  input: { userId: number; conversationId: string; assistantSeq: number },
): Promise<boolean> {
  const { rows } = await db.execute(sql`
    UPDATE research_run
       SET status = 'cancelled', failure = 'user', finished_at = now(), lease_until = NULL
     WHERE conversation_id = ${input.conversationId}::uuid AND user_id = ${input.userId}
       AND assistant_seq = ${input.assistantSeq} AND status IN ('queued','running')
    RETURNING id
  `);
  return rows.length > 0;
}

/** Veritabanında atomik ayırma; `settle` beklenebilsin diye son yazma saklanır. */
export function databaseLedger(
  db: Executor,
  cap = RESEARCH_DAILY_CAP_USD_MICROS,
): SpendLedger & { flushed(): Promise<unknown> } {
  let last: Promise<unknown> = Promise.resolve();
  const today = () => new Date().toISOString().slice(0, 10);
  return {
    async reserve(amount) {
      if (amount > cap) return false;
      const { rows } = await db.execute(sql`
        INSERT INTO research_spend AS s (day, usd_micros) VALUES (${today()}, ${amount})
        ON CONFLICT (day) DO UPDATE SET usd_micros = s.usd_micros + ${amount}
          WHERE s.usd_micros + ${amount} <= ${cap}
        RETURNING usd_micros
      `);
      return rows.length > 0;
    },
    settle(reserved, actual) {
      last = db
        .execute(sql`
          UPDATE research_spend SET usd_micros = GREATEST(0, usd_micros + ${actual - reserved})
           WHERE day = ${today()}
        `)
        .catch(() => console.error("[arastirma] spend settle failed"));
    },
    spentToday: () => 0,
    flushed: () => last,
  };
}

/** Perplexity birincil; hata verirse Linkup. İki anahtar da yoksa `null`. */
export function researchSearchProvider(env: Env = process.env): SearchProvider | null {
  const primary = env.PERPLEXITY_API_KEY?.trim();
  const fallback = env.LINKUP_API_KEY?.trim();
  const providers = [
    ...(primary ? [perplexityProvider(primary)] : []),
    ...(fallback ? [linkupProvider(fallback)] : []),
  ];
  const first = providers[0];
  if (!first) return null;
  const second = providers[1];
  if (!second) return first;
  return {
    ...first,
    async search(queries, signal) {
      try {
        const hits = await first.search(queries, signal);
        if (hits.length > 0) return hits;
      } catch (error) {
        console.error("[arastirma] primary search failed", (error as Error).name);
      }
      return second.search(queries, signal);
    },
  };
}

export type ResearchRuntime = Pick<
  ResearchDeps,
  "writer" | "reader" | "search" | "readPage" | "matchCatalog"
> & {
  ledger?: SpendLedger & { flushed?(): Promise<unknown> };
};

export function researchRuntime(env: Env = process.env): ResearchRuntime | null {
  const apiKey = env.GEMINI_API_KEY?.trim();
  const search = researchSearchProvider(env);
  if (!apiKey || !search) return null;
  return {
    writer: new GeminiClient(apiKey, {
      model: "gemini-3.8-flash",
      thinkingLevel: "low",
      timeoutMs: 25_000,
      maxAttempts: 2,
    }),
    reader: new GeminiClient(apiKey, {
      model: "gemini-3.5-flash-lite",
      timeoutMs: 15_000,
      maxAttempts: 2,
    }),
    search,
    readPage: createPageReader(),
  };
}

/** Aynı sohbetteki son biten araştırma: takip soruları aynı kanıtlardan cevaplanır. */
async function priorEvidence(db: Executor, conversationId: string, beforeSeq: number) {
  const { rows } = await db.execute<RunRow>(sql`
    SELECT * FROM research_run
     WHERE conversation_id = ${conversationId}::uuid AND status = 'done'
       AND assistant_seq < ${beforeSeq}
     ORDER BY assistant_seq DESC LIMIT 1
  `);
  const row = rows[0];
  if (!row?.report || !row.claims?.length) return undefined;
  return {
    question: row.question,
    entities: row.plan?.entities ?? [],
    claims: row.claims,
    sources: row.report.sources as Source[],
  };
}

const eventPayload = (event: ResearchEvent) => {
  const { type: _type, ...payload } = event;
  return JSON.stringify(payload);
};

/** Link mesajının ekrandaki sonuç kartları; okunamazsa boş. */
async function linkListings(db: Database, conversationId: string, seq: number) {
  const empty: Pick<ChatLinkSearchResults, "same" | "variants" | "similar"> = {
    same: [],
    variants: [],
    similar: [],
  };
  const { rows } = await db.execute<{ link: ChatLinkPayload | null }>(sql`
    SELECT payload->'link' AS link FROM chat_message
     WHERE conversation_id = ${conversationId}::uuid AND seq = ${seq}
  `);
  const link = rows[0]?.link;
  if (!link) return empty;
  const results = await loadChatLinkResults(db, link, await getChatLinkView(db, link));
  return results ?? empty;
}

/** Ürünün kendisi araştırıldığında değerlendirilen en çok ilan. */
const ADVISED_LISTINGS = 8;

/**
 * Sohbetteki kuyruktaki koşuyu yürütür. Tekrar çağrılması güvenlidir: koşu atomik alınır ve
 * kullanıcı başına aynı anda tek koşu çalışır. Hata fırlatmaz.
 */
export async function executeResearch(
  db: Database,
  input: { userId: number; conversationId: string },
  runtime: ResearchRuntime | null = researchRuntime(),
  env: Env = process.env,
): Promise<ResearchStatus | null> {
  if (!isChatResearchEnabled(input.userId, env)) return null;
  const claimed = await db.execute<RunRow>(sql`
    UPDATE research_run SET status = 'running',
           lease_until = now() + make_interval(secs => ${LEASE_SECONDS})
     WHERE id = (
       SELECT id FROM research_run
        WHERE conversation_id = ${input.conversationId}::uuid AND user_id = ${input.userId}
          AND status = 'queued'
        -- Sırayla: takip sorusu önceki araştırmanın kanıtını bulsun.
        ORDER BY assistant_seq LIMIT 1 FOR UPDATE SKIP LOCKED
     )
       AND NOT EXISTS (
         SELECT 1 FROM research_run
          WHERE user_id = ${input.userId} AND status = 'running' AND lease_until > now()
       )
    RETURNING *
  `);
  const run = claimed.rows[0];
  if (!run) return null;

  // Yazmalar sıraya girer: olaylar sırayla, maliyet izi koşu çökse de kalır.
  let writes: Promise<unknown> = Promise.resolve();
  const write = (task: () => Promise<unknown>) => {
    writes = writes
      .then(task)
      .catch((error: unknown) => console.error("[arastirma] write failed", (error as Error).name));
  };
  const usage = (row: { operation: string; model: string; units: number; cost: number }) =>
    write(() =>
      db.insert(apiUsage).values({
        sessionId: null,
        userId: input.userId,
        operation: row.operation,
        modelVersion: row.model,
        units: row.units,
        costMicros: row.cost,
        cacheHit: false,
      }),
    );
  const finish = async (
    status: ResearchStatus,
    fields: {
      plan?: unknown;
      claims?: unknown;
      report?: unknown;
      clarify?: string;
      failure?: string;
    } = {},
  ) => {
    await writes;
    const json = (value: unknown) => (value === undefined ? null : JSON.stringify(value));
    await db.execute(sql`
      UPDATE research_run SET status = ${status}, finished_at = now(), lease_until = NULL,
             plan = COALESCE(plan, '{}'::jsonb) || COALESCE(${json(fields.plan)}::jsonb, '{}'::jsonb),
             claims = ${json(fields.claims)}::jsonb,
             report = ${json(fields.report)}::jsonb,
             clarify = ${fields.clarify ?? null},
             failure = ${fields.failure ?? null}
       WHERE id = ${run.id}::uuid AND status = 'running'
    `);
    return status;
  };

  if (!runtime) return finish("failed", { failure: "not_configured" });
  const ledger = runtime.ledger ?? databaseLedger(db);
  const fx = parseFxMicros(env[LLM_COST_FX_ENV]);

  // "Durdur" ya da silinen sohbet koşuyu bırakır. Yeni mesaj BIRAKMAZ: önceki cevap yerinde tamamlanır.
  let cancelled = false;
  const poll = setInterval(() => {
    db.execute<{ status: string }>(sql`SELECT status FROM research_run WHERE id = ${run.id}::uuid`)
      .then(({ rows }) => {
        if (rows[0]?.status !== "running") cancelled = true;
      })
      .catch(() => {});
  }, CANCEL_POLL_MS);

  const advised = isChatAdvisorEnabled(input.userId, env);
  let published = false;
  const record = (event: ResearchEvent) => {
    if (event.type === "text") published = true;
    write(() =>
      db.execute(sql`
        WITH next AS (
          UPDATE research_run SET last_event_seq = last_event_seq + 1
                 ${
                   event.type === "plan"
                     ? sql`, plan = COALESCE(plan, '{}'::jsonb) || ${eventPayload(event)}::jsonb`
                     : sql``
}
           WHERE id = ${run.id}::uuid
          RETURNING last_event_seq
        )
        INSERT INTO research_event (run_id, event_seq, kind, payload)
        SELECT ${run.id}::uuid, last_event_seq, ${event.type}, ${eventPayload(event)}::jsonb
          FROM next
      `),
    );
  };
  /**
   * Karar 0356: araştırmanın kartlarını ortak danışman değerlendirir; metin cevabın son parçasıdır.
   * Dönen `entities`/`products` kartların tam olarak o kümeden çizilmesini sağlar.
   */
  const advise = async (plan: { entities?: string[]; products?: Record<string, number[]> }) => {
    const decided = run.plan?.decided;
    const reference = decided?.reference?.trim() ?? "";
    const budgetMax = decided?.constraints?.budgetMax ?? null;
    const speak = async (
      items: Parameters<typeof advisorItemsOf>[0],
      modelQuery: string | null,
    ) => {
      const view = await adviseList(db, {
        userId: input.userId,
        query: run.question,
        modelQuery,
        items: advisorItemsOf(items),
        budget: { minTry: null, maxTry: budgetMax },
      });
      if (!view) return false;
      record({ type: "text", text: advisorText(view) });
      return true;
    };
    // Link turunda kartlar link sonuçlarıdır; ürünün kendisi soruluyorsa değerlendirme onlardandır.
    if (decided?.reason === "link") {
      const listed = await linkListings(db, input.conversationId, run.assistant_seq);
      const own = [...listed.same, ...listed.variants];
      const items =
        decided.focus !== "alternatives" && own.length > 0
          ? own
          : [...listed.variants, ...listed.similar, ...listed.same];
      // `entities` boşaltılır: kartlar link sonuçlarında, araştırma ayrıca kart çizmez.
      if (items.length > 0 && (await speak(items, null))) return { entities: [], products: {} };
    }
    const entities = [...(plan.entities ?? [])];
    const products = { ...(plan.products ?? {}) };
    let ids = entities.flatMap((entity) => products[entity] ?? []);
    const itself = reference !== "" && decided?.focus !== "alternatives";
    // Fotoğrafta ürünün kendisi araştırıldıysa o ürünün ilanları değerlendirilir.
    if (itself && decided?.reason === "photo") {
      const listed = await findResearchProducts(
        db,
        reference,
        ADVISED_LISTINGS,
        budgetMax,
        decided.constraints?.category ?? null,
      );
      if (listed.length > 0) {
        if (!entities.includes(reference)) entities.unshift(reference);
        products[reference] = listed.map((item) => item.productId);
        ids = [...products[reference], ...ids];
      }
    }
    if (ids.length === 0) return null;
    const items = await loadResearchProducts(db, [...new Set(ids)], budgetMax);
    if (!(await speak(items, itself ? reference : null))) return null;
    return { entities, products };
  };

  try {
    const decided = run.plan?.decided;
    const focus = decided?.focus;
    // Benzer/karşılaştırma araştırması kendi kanıtını toplar; önceki kanıt yalnız takip sorusunundur.
    const prior =
      focus === "alternatives" || focus === "compare"
        ? undefined
        : await priorEvidence(db, input.conversationId, run.assistant_seq);
    const directive =
      run.plan?.directive ??
      // Karar 0344: adı geçen model yoksa soru bir teknoloji/olgu olabilir; konuyu motorun plan çağrısı belirler.
      (decided && focus && !prior && !(decided.assessProducts && isOpenEvidence(decided))
        ? directiveFromMove({
            question: run.question,
            depth: decided.depth,
            focus,
            reference: decided.reference ?? "",
            models: decided.models ?? [],
            criteria: decided.criteria ?? [],
            queries: decided.queries ?? [],
            constraints: decided.constraints ?? constraintsOfIntent(null),
          })
        : null);
    const result = await runResearch(
      {
        question: run.question,
        // Karar 0312: Director kapsamı belirlediyse motor yeniden karar vermez (yalnız planlar).
        depth: decided?.depth ?? "auto",
        ...(decided?.assessProducts ? { assessProducts: true } : {}),
        ...(advised ? { advised: true } : {}),
        ...(run.floor ? { floor: run.floor } : {}),
        ...(prior ? { prior } : {}),
        ...(directive ? { directive } : {}),
        ...(focus ? { focus } : {}),
        ...(decided?.reference ? { reference: decided.reference } : {}),
      },
      {
        matchCatalog: async (model, budgetMax) =>
          (
            await findResearchProducts(
              db,
              model,
              2,
              budgetMax,
              decided?.constraints?.category ?? null,
            )
          ).map((item) => item.productId),
        ...runtime,
        ledger,
        cancelled: () => cancelled,
        onCall: (call: LlmCall) =>
          usage({
            operation: RESEARCH_OPERATION,
            model: call.modelVersion,
            units: call.usage?.totalTokens ?? 0,
            cost: llmCallCostMicros(call),
          }),
        onSearch: (requests, usdMicros) =>
          usage({
            operation: RESEARCH_SEARCH_OPERATION,
            model: runtime.search.name,
            units: requests,
            cost: fx === null ? 0 : Math.round((usdMicros * fx) / 1_000_000),
          }),
        onEvent: record,
      },
    );
    await ledger.flushed?.();
    if (cancelled) return await finish("cancelled");
    if (result.status === "ok") {
      const cards =
        advised && result.report.showProducts !== false
          ? await advise(result.plan).catch(() => null)
          : null;
      const finished = await finish("done", {
        plan: cards ? { ...result.plan, ...cards } : result.plan,
        claims: result.claims,
        report: result.report,
      });
      await noteLeagueResearchRun(db, run.id, input.userId);
      return finished;
    }
    if (result.status === "skipped") {
      // Bütçe dolması kullanıcıya söylenir; "gerek yok" sessizce gizlenir.
      return result.reason === "budget"
        ? await finish("failed", { failure: "budget" })
        : await finish("skipped", { failure: result.reason });
    }
    // Gerçek neden kaydedilir ve loglanır (metin ve kimlik taşımaz).
    console.error("[arastirma] run failed", result.reason.slice(0, 100));
    // Araştırma tamamlanmasa da değerlendirme verilir. Metinsiz arama turunda arayüz arama sonucunu
    // (kendi değerlendirmesiyle) gösterir; link turunda ya da kısmi metinde burada yazılır.
    const cards =
      advised && (published || decided?.reason === "link")
        ? await advise({}).catch(() => null)
        : null;
    return await finish("failed", {
      failure: result.reason.slice(0, 100),
      ...(cards ? { plan: cards } : {}),
    });
  } catch (error) {
    console.error("[arastirma] run failed", (error as Error).name);
    return await finish("failed", { failure: "unknown" }).catch(() => "failed" as const);
  } finally {
    clearInterval(poll);
  }
}

/** Koşuda bulunan ürünlerin güncel kartları; yayından kalkan ya da bütçeyi aşan düşer. */
export async function loadResearchProducts(
  db: Database,
  productIds: readonly number[],
  budgetMax: number | null = null,
): Promise<(SearchResultItem & { condition: string | null })[]> {
  const items = await cardsForProducts(
    db,
    productIds,
    budgetMax === null ? {} : { price_max: budgetMax * 100 },
  );
  return items.map((item) => ({ ...item, condition: titleCondition(item.title) }));
}

/**
 * Araştırılan modelin katalogdaki karşılığı. Yalnız TAM model (`research-match.ts`); fiyat her
 * gösterimde güncel okunur.
 */
export async function findResearchProducts(
  db: Database,
  entity: string,
  limit = 2,
  /** Kullanıcının üst bütçesi (TL): aşan teklif kart olarak gösterilmez. */
  budgetMax: number | null = null,
  /**
   * Turun ürün türü ("ayakkabı"). Model adı türü söylemez: "Air Jordan 1" adlı yapı seti de tam ad
   * eşleşmesidir. Aramanın tür denetimi (karar 0351) burada aynı kuralla uygulanır.
   */
  type: string | null = null,
): Promise<(SearchResultItem & { condition: string | null })[]> {
  const [result, check] = await Promise.all([
    searchByIntent(db, { ...emptyIntent(entity), priceMax: budgetMax }),
    type?.trim() ? queryTypeFit(db, { text: type, unparsed: "" }) : null,
  ]);
  const fits = (wanted: TypeFit) =>
    result.outcome.items.filter(
      (item) =>
        check && typeFit(check.profile, item.title, item.categoryPath, check.taxonomy) === wanted,
    );
  const items = check ? [...fits("fit"), ...fits("unsure")] : result.outcome.items;
  return rankResearchProducts(entity, items, limit);
}
