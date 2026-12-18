/**
 * Sohbet içi araştırmanın yaşam döngüsü (karar 0273). Tur hemen kapanır; koşu `research_run`
 * satırı olarak kuyruklanır, web süreci `executeResearch` ile yürütür, adımlar `research_event`e yazılır.
 * Motor `../research/` içindedir; burada yalnız tetikleme, kayıt, bütçe ve maliyet izi vardır.
 */
import { apiUsage, type Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import type { LlmCall } from "../llm/client.ts";
import { GeminiClient } from "../llm/gemini.ts";
import { LLM_COST_FX_ENV, llmCallCostMicros, parseFxMicros } from "../llm/pricing.ts";
import { RESEARCH_DAILY_CAP_USD_MICROS, type SpendLedger } from "../research/budget.ts";
import { directResearch } from "../research/director.ts";
import { isResearchable, type ResearchDeps, runResearch } from "../research/engine.ts";
import { createPageReader } from "../research/page.ts";
import { linkupProvider, perplexityProvider, type SearchProvider } from "../research/providers.ts";
import type {
  Claim,
  Directive,
  ResearchConstraints,
  ResearchContext,
  ResearchEvent,
  ResearchReport,
  Source,
} from "../research/types.ts";
import type { SearchResultItem } from "../search/result-types.ts";
import { hasModel, parseComparison } from "./compare-intent.ts";
import { emptyIntent } from "./intent.ts";
import { rankResearchProducts } from "./research-match.ts";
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

const fold = (text: string) =>
  text.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i");

// Soru eki, seçim/değerlendirme sözcükleri. Düz ürün araması ("siyah elbise") eşleşmez.
const ASKS =
  /(?<!\p{L})(mi|mu|miyim|midir|mudur|misin|hangi\p{L}*|karsilastir\p{L}*|kiyasla\p{L}*|fark\p{L}*|oner\p{L}*|tavsiye\p{L}*|nasil|vs|arastir\p{L}*|incele\p{L}*|artilari|eksileri|deger|alinir)(?!\p{L})/u;
const FOLLOW_UP = /(?<!\p{L})(peki|neden|niye|bunun|bunlarin|ikisi\p{L}*)(?!\p{L})|\?\s*$/u;

/** Ucuz ön süzgeç; asıl "gerekli mi" kararını plan modeli verir (`depth: none`). */
export function looksLikeResearchQuestion(text: string, hasPrior = false): boolean {
  const value = fold(text.trim());
  if (value.length < 8 || /https?:\/\/|www\./.test(value)) return false;
  return ASKS.test(value) || (hasPrior && FOLLOW_UP.test(value));
}

export interface ResearchCandidate {
  /** Son mesajın metni (seçenek etiketi ya da atlama dahil). */
  text: string;
  floor: "full" | null;
  /** Soru biçiminde ya da bekleyen bir araştırma sorusunun cevabı: başlık tabanlı cevap yazılmaz. */
  direct: boolean;
  /** Bekleyen bir araştırma sorusunun cevabı (seçenek/atlama dahil). */
  answering: boolean;
}

/** Kullanıcı açıkça haricî kaynak (inceleme, yorum, araştırma) istiyor: gösterilen ürünlerden cevap yetmez. */
const EXTERNAL_INFO =
  /(?<!\p{L})(arastir\p{L}*|incele(me|meler\p{L}*)|yorum\p{L}*|review\p{L}*|kullanici deneyim\p{L}*|internet\p{L}*|haric\p{L}*|test\p{L}*)(?!\p{L})/u;

export function asksExternalInfo(text: string): boolean {
  return EXTERNAL_INFO.test(fold(text));
}

/**
 * Mesaj yönlendiriciye gidecek mi. Ucuz süzgeç: soru biçimi, bekleyen soru ya da süren bir araştırma
 * konusu. Ne yapılacağına (soru, araştırma, düz arama) süzgeç değil yönlendirici karar verir.
 */
export async function planResearchTurn(
  db: Executor,
  input: {
    userId: number;
    conversationId: string;
    text: string;
    /** Son asistan mesajı bir soruydu. */
    afterQuestion?: boolean;
  },
  env: Env = process.env,
): Promise<ResearchCandidate | null> {
  if (!isChatResearchEnabled(input.userId, env)) return null;
  const { rows } = await db.execute<{ status: string; topic: boolean }>(sql`
    SELECT status, true AS topic FROM research_run
     WHERE conversation_id = ${input.conversationId}::uuid
     ORDER BY assistant_seq DESC LIMIT 1
  `);
  const last = rows[0];
  const text = input.text.trim();
  const hasPrior = last !== undefined && ["done", "running", "queued"].includes(last.status);
  const asks = looksLikeResearchQuestion(text, hasPrior);
  const answering = last?.status === "clarify" || (await askedByResearch(db, input));
  // Araştırma açılmış bir sohbette her mesaj yönlendiriciye gider ("dikey süpürge", "50 bin TL").
  if (!asks && !answering && !hasPrior) return null;
  const named = parseComparison(text);
  return {
    text: text.slice(0, 1000),
    floor: named && named.length >= 2 && named.every(hasModel) ? "full" : null,
    direct: asks || answering,
    answering,
  };
}

/** Son asistan mesajı yönlendiricinin sorusu mu (koşu henüz yok, konu açık). */
async function askedByResearch(
  db: Executor,
  input: { conversationId: string; afterQuestion?: boolean },
): Promise<boolean> {
  if (input.afterQuestion === false) return false;
  const { rows } = await db.execute(sql`
    SELECT 1 FROM chat_message
     WHERE conversation_id = ${input.conversationId}::uuid AND role = 'assistant'
       AND kind = 'clarify' AND payload ->> 'research' = 'true'
       AND seq = (SELECT max(seq) FROM chat_message
                   WHERE conversation_id = ${input.conversationId}::uuid AND role = 'assistant')
  `);
  return rows.length > 0;
}

/** Yönlendirici turun içinde çalışır: yanıt bundan fazla bekletilmez. */
const DIRECT_TIMEOUT_MS = 15_000;
const DIRECT_RESERVE_USD_MICROS = 20_000;

/**
 * Turun kararı (karar 0275): tüm sohbet bağlamıyla soru, araştırma ya da düz arama. Bütçe dolu,
 * yapılandırma eksik, metin süzgece takılıyor ya da model yanıt vermiyorsa `null` döner.
 */
export async function directTurn(
  db: Database,
  input: {
    userId: number;
    conversationId: string;
    text: string;
    context: ResearchContext;
  },
  runtime: ResearchRuntime | null = researchRuntime(),
  env: Env = process.env,
): Promise<Directive | null> {
  if (!runtime || !isResearchable(input.text)) return null;
  const ledger = runtime.ledger ?? databaseLedger(db);
  if (!(await ledger.reserve(DIRECT_RESERVE_USD_MICROS))) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fx = parseFxMicros(env[LLM_COST_FX_ENV]);
  let spent = 0;
  const pending: Promise<unknown>[] = [];
  // Kural 9: her çağrı HEMEN yazılır; zaman aşımından sonra dönen çağrı da kaydedilir (eskiden kayboluyordu).
  const record = (call: LlmCall) => {
    const cost = llmCallCostMicros(call);
    spent += fx ? Math.ceil((cost * 1_000_000) / fx) : DIRECT_RESERVE_USD_MICROS;
    pending.push(
      db
        .insert(apiUsage)
        .values({
          sessionId: null,
          userId: input.userId,
          operation: RESEARCH_OPERATION,
          modelVersion: call.modelVersion,
          units: call.usage?.totalTokens ?? 0,
          costMicros: cost,
          cacheHit: false,
        })
        .catch(() => console.error("[arastirma] usage write failed")),
    );
  };
  try {
    // assistant_seq integer: en büyük değer "hepsinden önce" demektir.
    const prior = await priorEvidence(db, input.conversationId, 2_147_483_647);
    const previous = await lastConstraints(db, input.conversationId);
    const running = await db.execute<{ question: string }>(sql`
      SELECT question FROM research_run
       WHERE conversation_id = ${input.conversationId}::uuid AND status IN ('queued','running')
       ORDER BY assistant_seq DESC LIMIT 1
    `);
    const open = running.rows[0]?.question;
    return await Promise.race([
      directResearch(
        {
          question: input.text,
          context: {
            ...input.context,
            ...(previous ? { previous } : {}),
            ...(open ? { running: open } : {}),
          },
          ...(prior ? { prior } : {}),
        },
        async (request) => {
          const result = await runtime.writer.generateJson(request, { onCall: record });
          return result.value as Record<string, unknown>;
        },
      ),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), DIRECT_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    console.error("[arastirma] director failed", (error as Error).name);
    return null;
  } finally {
    clearTimeout(timer);
    await Promise.all(pending);
    ledger.settle(DIRECT_RESERVE_USD_MICROS, spent);
    await ledger.flushed?.();
  }
}

async function lastConstraints(
  db: Executor,
  conversationId: string,
): Promise<ResearchConstraints | undefined> {
  const { rows } = await db.execute<{ constraints: ResearchConstraints | null }>(sql`
    SELECT plan -> 'constraints' AS constraints FROM research_run
     WHERE conversation_id = ${conversationId}::uuid AND plan ? 'constraints'
     ORDER BY assistant_seq DESC LIMIT 1
  `);
  return rows[0]?.constraints ?? undefined;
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
    directive?: Directive | null;
    /** Karar 0312: Director'ın kapsam kararı (motor yeniden karar vermez). */
    decided?: { depth: "light" | "full"; reason: string } | null;
  },
): Promise<void> {
  const plan = input.decided
    ? JSON.stringify({ decided: input.decided })
    : input.directive
      ? JSON.stringify({
          directive: input.directive,
          constraints: input.directive.constraints,
          reply: input.directive.reply,
          intro: input.directive.plan.intro,
          criteria: input.directive.plan.criteria,
          entities: input.directive.plan.entities,
        })
      : null;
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
    decided?: { depth: "light" | "full"; reason: string };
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
  constraints: row.plan?.constraints ?? null,
  report: row.report,
  claims: row.claims ?? [],
  clarify: row.clarify,
  failure: row.failure,
  steps: { queries: [], sources: [] },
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
       AND e.kind IN ('query', 'source_read')
     ORDER BY e.run_id, e.event_seq
  `);
  return rows.map((row) => {
    const own = events.rows.filter((e) => e.run_id === row.id);
    return {
      ...view(row),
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

export type ResearchRuntime = Pick<ResearchDeps, "writer" | "reader" | "search" | "readPage"> & {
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

  try {
    const prior = await priorEvidence(db, input.conversationId, run.assistant_seq);
    const result = await runResearch(
      {
        question: run.question,
        // Karar 0312: Director kapsamı belirlediyse motor yeniden karar vermez (yalnız planlar).
        depth: run.plan?.decided?.depth ?? "auto",
        ...(run.floor ? { floor: run.floor } : {}),
        ...(prior ? { prior } : {}),
        ...(run.plan?.directive ? { directive: run.plan.directive } : {}),
      },
      {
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
        onEvent: (event) => {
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
        },
      },
    );
    await ledger.flushed?.();
    if (cancelled) return await finish("cancelled");
    if (result.status === "ok") {
      return await finish("done", {
        plan: result.plan,
        claims: result.claims,
        report: result.report,
      });
    }
    if (result.status === "skipped") {
      // Bütçe dolması kullanıcıya söylenir; "gerek yok" sessizce gizlenir.
      return result.reason === "budget"
        ? await finish("failed", { failure: "budget" })
        : await finish("skipped", { failure: result.reason });
    }
    // Gerçek neden kaydedilir ve loglanır (metin ve kimlik taşımaz).
    console.error("[arastirma] run failed", result.reason.slice(0, 100));
    return await finish("failed", { failure: result.reason.slice(0, 100) });
  } catch (error) {
    console.error("[arastirma] run failed", (error as Error).name);
    return await finish("failed", { failure: "unknown" }).catch(() => "failed" as const);
  } finally {
    clearInterval(poll);
  }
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
): Promise<(SearchResultItem & { condition: string | null })[]> {
  const result = await searchByIntent(db, { ...emptyIntent(entity), priceMax: budgetMax });
  return rankResearchProducts(entity, result.outcome.items, limit);
}
