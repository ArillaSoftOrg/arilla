/**
 * Sohbet kaliciligi ve tur orkestrasyonu (docs/decisions/0074).
 *
 * Akis (iki ayri adim, ikisi de tekrar-guvenli):
 *   1. `createConversation` / `submitUserMessage`: kullanici mesajini kaydeder.
 *      Model cagrisi YOK; kisa bir islem + satir kilidi.
 *   2. `processPendingTurn`: cevaplanmamis son kullanici mesajini yorumlar ve
 *      asistan mesajini yazar. Model cagrisi islem DISINDADIR; es zamanli ikinci
 *      tur `processing_until` kirasiyla engellenir.
 *
 * Her sorgu `user_id` ile birlikte yapilir: baskasinin sohbeti `not_found`.
 * Hicbir yerde mesaj metni loglanmaz.
 */

import { createHash } from "node:crypto";
import {
  apiUsage,
  chatAttachment,
  chatExplanationFeedback,
  chatMessage,
  chatResultFeedback,
  conversation,
  type Database,
} from "@arilla/db";
import { and, asc, desc, eq, gte, isNull, lt, lte, or, sql } from "drizzle-orm";
import { isFeatureUser } from "../access/feature-users.ts";
import { buildLedger } from "../clarification/ledger.ts";
import { ledgerEventsFromMessages } from "../clarification/ledger-events.ts";
import {
  chatTurnFailureLog,
  failureFromChatTurn,
  recordModelFailure,
} from "../eval/model-errors.ts";
import type { LlmCall, LlmErrorCode } from "../llm/client.ts";
import { llmCallCostMicros } from "../llm/pricing.ts";
import type { QuotaWindow } from "../quota/policy.ts";
import {
  type ProviderBudgetHooks,
  type ProviderBudgetReservation,
  reserveProviderBudget,
  settleProviderBudget,
} from "../quota/provider-budget.ts";
import {
  consumeQuota,
  type QuotaConsumer,
  type QuotaReleaser,
  releaseQuota,
} from "../quota/redis-windows.ts";
import { isRedisUnavailableError } from "../redis/client.ts";
import { isResearchable } from "../research/engine.ts";
import {
  ADULT_CLARIFY_TEXT,
  adultRefusal,
  classifyAdultText,
  isRestrictedText,
} from "../safety/adult-content.ts";
import { loadLexiconCached } from "../search/lexicon-cache.ts";
import { parseQueryText } from "../search/parse-query.ts";
import { providerCallsToday } from "../search/query-interpretation.ts";
import type { SortMode } from "../search/types.ts";
import { isWebSearchEnabled } from "../web-search/config.ts";
import {
  type ActionRejection,
  applyAction,
  parseActionEnvelope,
  validateAction,
} from "./actions.ts";
import { adviseShown, asksAboutShown } from "./advise-shown.ts";
import { advisorOrderedSnapshot, isChatAdvisorEnabled, loadEarlierGuidance } from "./analysis.ts";
import {
  type AnswerParagraph,
  looksLikeResultQuestion,
  RESULT_FACT_LIMIT,
  type ResultFact,
  toResultFacts,
} from "./answer.ts";
import {
  type AnswerReferences,
  citedReferences,
  factsFromSnapshot,
  findAnswerSnapshot,
  parseAnswerReferences,
} from "./answer-refs.ts";
import {
  clarifyGateLog,
  clarifyPolicyMode,
  gateTurn,
  loadFacetProfile,
  loadIntentFacetProfile,
} from "./clarify-gate.ts";
import { clarifyV2ModeFor } from "./clarify-v2-flag.ts";
import { COMPARISON_HISTORY } from "./compare-context.ts";
import { hasModel, parseComparison } from "./compare-intent.ts";
import { comparisonOptions } from "./compare-routing.ts";
import {
  CHAT_CLIENT_OPTIONS,
  CHAT_DAILY_CALL_CAP,
  CHAT_LEASE_SECONDS,
  CHAT_RETENTION_DAYS,
  CHAT_TURN_OPERATION,
  chatMessageLimits,
  chatTestQuotaLimits,
  chatTurnRunLimits,
  chatTurnsPerHour,
  isChatAnswerEnabled,
  isChatAnswerProductRefsEnabled,
  isChatImageEnabled,
  isChatLinkEnabled,
  isChatTurnV3Enabled,
  isChatUxV2Enabled,
  MAX_USER_MESSAGES_PER_CONVERSATION,
  USER_MESSAGE_MAX,
} from "./config.ts";
import {
  CHAT_LIMITS,
  type ClarifyOption,
  type ClarifyQuestion,
  cleanText,
  type ModelTurn,
  parseClarifyQuestion,
  type SearchIntent,
  type SearchIntentPatch,
} from "./contract.ts";
import {
  isDirectorEnabled,
  researchMove,
  validateMoves,
  wantsEvaluation,
} from "./director/moves.ts";
import { validateChatFeedback } from "./feedback.ts";
import {
  dropRepeatedGuidance,
  guidanceApplies,
  isChatGuidanceEnabled,
  parseStoredGuidance,
  validateGuidance,
} from "./guidance/guidance.ts";
import {
  CHAT_ATTACHMENTS_PER_CONVERSATION,
  decideContextImage,
  type ImageContextDecision,
  imageSuggestions,
  isImageTurn,
} from "./image-context.ts";
import { photoResearch, relaxPhotoIntent } from "./image-identity.ts";
import {
  anchorQueryToTopic,
  groundSkipQuery,
  keepTopicOnAnswer,
  mergeSearchIntent,
  parseStoredIntent,
  previousTopicIntents,
} from "./intent.ts";
import {
  CHAT_CONTEXT_MESSAGES,
  type ChatImageInput,
  type ChatInterpreter,
  fallbackTurnAfterNewTopic,
  type InterpretationOutcome,
  type InterpretRequest,
  interpretTurn,
  type TranscriptMessage,
  type UserInput,
} from "./interpreter.ts";
import { type ChatLinkPayload, extractChatLink, parseChatLinkPayload } from "./link.ts";
import { planLinkTurn } from "./link-turn.ts";
import { type LiveAdvisorDeps, runLiveAdvisor } from "./live-advisor.ts";
import {
  type ChatLivePayload,
  defaultLiveSessionStore,
  isChatLiveEnabledFor,
  type LiveTurnDeps,
  parseChatLivePayload,
  planLiveTurn,
  purgeLiveSessions,
} from "./live-chat.ts";
import { catalogCompareSources } from "./live-followup.ts";
import { planLiveFollowUp } from "./live-followup-turn.ts";
import { planSecondHandTurn } from "./live-secondhand.ts";
import { recordTurnMetric, stageMsFromTimings, tokenTotals } from "./metrics.ts";
import { chatCapabilities } from "./need/capabilities.ts";
import { HONEST_TEXT, isNeedRoutingEnabled, type Need, parseNeed } from "./need/need.ts";
import { decideNextStep, nextStepLog, softAsk } from "./next-step.ts";
import { parseOpening, validateOpening } from "./opening.ts";
import {
  beginStage,
  isChatOpeningEnabled,
  type ProgressContext,
  progressContext,
  publishOpening,
  runWithProgress,
  withStage,
} from "./progress.ts";
import {
  constraintsOfIntent,
  isChatResearchEnabled,
  queueResearchRun,
  type ResearchDecision,
  type ResearchRuntime,
  researchRuntime,
} from "./research.ts";
import { searchByIntent } from "./search-adapter.ts";
import { intentHash, itemsFromSnapshot, loadTurnSearch } from "./snapshot.ts";
import { type ChatTimings, createChatTimer, logChatTimings } from "./timing.ts";
import {
  acquireTurnLease,
  beginModelCall,
  checkpointIntent,
  ensureTurn,
  isChatSseEnabled,
  type SnapshotRow,
  supersedeOlderTurns,
  type TurnLease,
  type TurnOutcome,
  transitionTurn,
} from "./turn-store.ts";
import { type ChatViewTab, factSortFor, parseViewTab, resolveViewTab } from "./view-tab.ts";

export type ChatInputRequest =
  /**
   * `questionId`: yalniz soru kartinin ICINDEN yazilan serbest cevapta (karar 0412). Varsa sunucu
   * islem icinde bekleyen sorunun bu soru oldugunu dogrular; eski kartin metni yeni soruya baglanmaz.
   * Alt mesaj kutusu ve eski istemciler alani gondermez: davranis degismez.
   */
  | { kind: "text"; text: string; questionId?: string }
  /** `values`: karar 0283, yalniz `mode: "multi"` sorusunda birden fazla secim (>= 2). */
  | { kind: "option"; questionId: string; value: string; values?: readonly string[] }
  | { kind: "skip"; questionId: string };

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Executor = Database | Tx;

// ---------------------------------------------------------------------------
// Okuma
// ---------------------------------------------------------------------------

/** Karar 0091: asistan mesajinin `payload.imageSummary` kaydi. */
export interface StoredImageSummary {
  attachmentId: string;
  text: string;
}

export type ChatMessageView =
  | {
      id: number;
      seq: number;
      role: "user";
      kind: "text" | "option" | "skip";
      content: string;
      /** `option` icin secilen degerin kimligi (sunucuda dogrulanmis). */
      value: string | null;
      /** Karar 0078: mesaja eklenen gorselin kimligi (`/sohbet/gorsel/[id]`); yoksa `null`. */
      attachmentId?: string | null;
      /** Karar 0211: mesaj gonderilirken aktif olan sonuc sekmesi (ham `?sirala=`); yoksa tanimsiz. */
      viewTab?: ChatViewTab;
    }
  | {
      id: number;
      seq: number;
      role: "assistant";
      kind: "clarify";
      content: string;
      question: ClarifyQuestion | null;
      /** Karar 0308: dogrulanmis genel rehber parcalari (eski kayitlarda yok). */
      guidance?: string[];
      /** Karar 0091: bu turda modelin urettigi gorsel ozeti (hangi eke ait oldugu ile). */
      imageSummary?: StoredImageSummary | null;
    }
  | {
      id: number;
      seq: number;
      role: "assistant";
      kind: "search" | "notice";
      content: string;
      intent: SearchIntent | null;
      source: "model" | "fallback" | null;
      /** 0055: sonuc blogune verilen oy; `null` = oy yok. */
      helpful: boolean | null;
      /** Karar 0202: degerlendirme metnine verilen AYRI oy; `null`/yok = oy yok (ya da tablo yok). */
      explanationHelpful?: boolean | null;
      /** Karar 0308: aramayla birlikte sorulan, engellemeyen netlestirme sorusu (eski kayitlarda yok). */
      question?: ClarifyQuestion;
      /** Karar 0348: danışman değerlendirmesi istendi mi; yoksa (eski kayıt, Director kapalı) eski davranış. */
      evaluate?: boolean;
      /** Karar 0336: fotografli aramada sorulmayan sorunun secenekleri (takip onerisi). */
      suggestions?: string[];
      /** Karar 0090: link mesajinin yuku (`payload.link`); yalnizca link `notice`larinda. */
      link?: ChatLinkPayload;
      /** Karar 0322 (Faz C-2): canli internet arastirmasi yuku (`payload.live`); yalnizca referans ve durum. */
      live?: ChatLivePayload;
      /** Karar 0211: sonuc cevabi (`notice`) hangi sekmenin siralamasindaki urunlere gore yazildi. */
      answerTab?: ChatViewTab;
      /** Karar 0270: dogrulanan cevabin dayandigi urunler (yalniz `notice`; eski cevaplarda yok). */
      answerRefs?: AnswerReferences;
      /** Karar 0343: giristen once gorulen misafir aramasi (yalniz `notice`; sonuclar adimlardan yeniden kurulur). */
      guestSearch?: GuestSearchRef;
      /** Karar 0308: dogrulanmis genel rehber parcalari (eski kayitlarda yok). */
      guidance?: string[];
      imageSummary?: StoredImageSummary | null;
    };

/** Karar 0343: misafir aramasinin yeniden kurulmasi icin gereken URL durumu (`q` ve `n`). */
export interface GuestSearchRef {
  query: string;
  steps: string[];
}

export interface GuestReply {
  content: string;
  search: GuestSearchRef;
  /** Takip mesajinin baglami; sunucuda misafir aramasindan uretilir. */
  intent: SearchIntent;
}

function guestSearchOf(payload: Record<string, unknown> | null): { guestSearch?: GuestSearchRef } {
  const raw = payload?.guestSearch;
  if (typeof raw !== "object" || raw === null) return {};
  const { query, steps } = raw as Record<string, unknown>;
  if (typeof query !== "string" || query.length === 0 || !Array.isArray(steps)) return {};
  return { guestSearch: { query, steps: steps.filter((s): s is string => typeof s === "string") } };
}

export interface ConversationView {
  id: string;
  title: string;
  currentIntent: SearchIntent | null;
  pendingQuestion: ClarifyQuestion | null;
  /** Son mesaj kullanicinindir: asistan cevabi bekleniyor. */
  awaitingReply: boolean;
  messages: ChatMessageView[];
}

/** Yalnizca yazili kimlik; sahiplik sunum aninda sorguda denetlenir. */
function attachmentIdOf(payload: Record<string, unknown> | null): string | null {
  const id = payload?.attachmentId;
  return typeof id === "string" && isUuid(id) ? id : null;
}

function imageSummaryOf(payload: Record<string, unknown> | null): StoredImageSummary | null {
  const raw = payload?.imageSummary;
  if (typeof raw !== "object" || raw === null) return null;
  const { attachmentId, text } = raw as Record<string, unknown>;
  if (typeof attachmentId !== "string" || !isUuid(attachmentId)) return null;
  if (typeof text !== "string" || text.length === 0) return null;
  return { attachmentId, text };
}

/** Ozet yoksa alan hic eklenmez: eski gorunum sekli (ve testleri) degismez. */
function withSummary(
  payload: Record<string, unknown> | null,
): { imageSummary: StoredImageSummary } | Record<string, never> {
  const summary = imageSummaryOf(payload);
  return summary ? { imageSummary: summary } : {};
}

/** Yalniz fotograf gonderildiginde `content` yer tutucudur; gorunumde bos sayilir. */
export const IMAGE_ONLY_CONTENT = "(görsel)";

function sourceOf(payload: Record<string, unknown> | null): "model" | "fallback" | null {
  const source = payload?.source;
  return source === "model" || source === "fallback" ? source : null;
}

/** Yönlendiriciye/Director'a giden gösterilen ürün satırı: başlık — fiyat (mağaza). Kimlik/bağlantı yok. */
function shownLine(fact: ResultFact): string {
  return `${fact.title}${fact.price_try !== null ? ` — ${fact.price_try} TL` : ""}${fact.store ? ` (${fact.store})` : ""}`;
}

function guidanceOf(payload: Record<string, unknown> | null): { guidance?: string[] } {
  const guidance = parseStoredGuidance(payload?.guidance);
  return guidance ? { guidance } : {};
}

/** Paylasim gorunumu (`share.ts`) ayni cevirimi kullanir; oy ve sahiplik bilgisi orada atilir. */
export function toView(
  row: typeof chatMessage.$inferSelect,
  helpful: boolean | null = null,
  explanationHelpful: boolean | null = null,
): ChatMessageView {
  const payload = row.payload;
  if (row.role === "user") {
    return {
      id: row.id,
      seq: row.seq,
      role: "user",
      kind: row.kind === "option" || row.kind === "skip" ? row.kind : "text",
      content: payload?.imageOnly === true ? "" : row.content,
      value: typeof payload?.value === "string" ? payload.value : null,
      attachmentId: attachmentIdOf(payload),
      ...(parseViewTab(payload?.viewTab)
        ? { viewTab: parseViewTab(payload?.viewTab) as ChatViewTab }
        : {}),
    };
  }
  if (row.kind === "clarify") {
    return {
      id: row.id,
      seq: row.seq,
      role: "assistant",
      kind: "clarify",
      content: row.content,
      question: parseClarifyQuestion(payload?.question),
      ...guidanceOf(payload),
      ...withSummary(payload),
    };
  }
  const link = row.kind === "notice" ? parseChatLinkPayload(payload?.link) : null;
  const live = row.kind === "notice" ? parseChatLivePayload(payload?.live) : null;
  const answerRefs = row.kind === "notice" ? parseAnswerReferences(payload?.answer) : null;
  return {
    id: row.id,
    seq: row.seq,
    role: "assistant",
    kind: row.kind === "notice" ? "notice" : "search",
    content: row.content,
    intent: parseStoredIntent(payload?.intent),
    source: sourceOf(payload),
    helpful,
    ...(explanationHelpful === null ? {} : { explanationHelpful }),
    ...(link ? { link } : {}),
    ...(live ? { live } : {}),
    ...(answerRefs ? { answerRefs } : {}),
    ...(row.kind === "notice" ? guestSearchOf(payload) : {}),
    ...(row.kind === "notice" && parseViewTab(payload?.answerTab)
      ? { answerTab: parseViewTab(payload?.answerTab) as ChatViewTab }
      : {}),
    ...guidanceOf(payload),
    ...(row.kind === "search" && suggestionsOf(payload)),
    ...(row.kind === "search" && typeof payload?.evaluate === "boolean"
      ? { evaluate: payload.evaluate }
      : {}),
    ...(row.kind === "search" && parseClarifyQuestion(payload?.question)
      ? { question: parseClarifyQuestion(payload?.question) as ClarifyQuestion }
      : {}),
    ...withSummary(payload),
  };
}

function suggestionsOf(payload: Record<string, unknown> | null): { suggestions?: string[] } {
  const raw = payload?.suggestions;
  const list = Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
  return list.length > 0 ? { suggestions: list } : {};
}

function buildView(
  row: typeof conversation.$inferSelect,
  rows: readonly (typeof chatMessage.$inferSelect)[],
  helpfulById: ReadonlyMap<number, boolean> = new Map(),
  explanationById: ReadonlyMap<number, boolean> = new Map(),
): ConversationView {
  const messages = rows.map((message) =>
    toView(message, helpfulById.get(message.id) ?? null, explanationById.get(message.id) ?? null),
  );
  return {
    id: row.id,
    title: row.title,
    currentIntent: parseStoredIntent(row.currentSearchIntent),
    pendingQuestion: parseClarifyQuestion(row.pendingQuestion),
    awaitingReply: messages.at(-1)?.role === "user",
    messages,
  };
}

function loadMessageRows(db: Executor, conversationId: string) {
  return db
    .select()
    .from(chatMessage)
    .where(eq(chatMessage.conversationId, conversationId))
    .orderBy(asc(chatMessage.seq));
}

/** Sahiplik denetimi sorguda: baskasinin ya da olmayan sohbet icin `null`. */
export async function loadConversation(
  db: Executor,
  input: { userId: number; conversationId: string },
): Promise<ConversationView | null> {
  if (!isUuid(input.conversationId)) return null;
  const [row] = await db
    .select()
    .from(conversation)
    .where(and(eq(conversation.id, input.conversationId), eq(conversation.userId, input.userId)));
  if (!row) return null;
  // Mesajlar ve oylar birbirine bagimli degil: tek tur.
  const [rows, votes, explanationVotes] = await Promise.all([
    loadMessageRows(db, row.id),
    db
      .select({ messageId: chatResultFeedback.messageId, helpful: chatResultFeedback.helpful })
      .from(chatResultFeedback)
      .where(eq(chatResultFeedback.conversationId, row.id))
      .catch((error: unknown) => {
        // 0055 henuz uygulanmamis bir veritabaninda (kod migration'dan once dagitilirsa) oy yok sayilir.
        if (isMissingTable(error)) return [];
        throw error;
      }),
    // Karar 0202: degerlendirme oyu; migration 0116 yokken (kod once dagitildiysa) oy yok sayilir.
    db
      .select({
        messageId: chatExplanationFeedback.messageId,
        helpful: chatExplanationFeedback.helpful,
      })
      .from(chatExplanationFeedback)
      .where(eq(chatExplanationFeedback.conversationId, row.id))
      .catch((error: unknown) => {
        if (isMissingTable(error)) return [];
        throw error;
      }),
  ]);
  return buildView(
    row,
    rows,
    new Map(votes.map((vote) => [vote.messageId, vote.helpful])),
    new Map(explanationVotes.map((vote) => [vote.messageId, vote.helpful])),
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

// ---------------------------------------------------------------------------
// Yazma: kullanici mesaji
// ---------------------------------------------------------------------------

export type CreateConversationResult =
  | { status: "created"; conversationId: string; reused?: true }
  | { status: "invalid_input" }
  | { status: "rate_limited"; window?: QuotaWindow };

export type SubmitMessageResult =
  | { status: "queued"; seq: number }
  | { status: "duplicate" }
  | { status: "busy" }
  | { status: "rate_limited" }
  | { status: "conversation_full" }
  /** Karar 0091: konusma basina gorsel ust siniri doldu. */
  | { status: "image_limit" }
  | { status: "invalid_input" }
  | { status: "invalid_option" }
  | { status: "not_found" };

function cleanUserText(value: unknown): string | null {
  return cleanText(value, USER_MESSAGE_MAX);
}

function requestKeyOrNull(value: string | undefined): string | null {
  return value !== undefined && value.length >= 8 && value.length <= 100 ? value : null;
}

/** Kullanicinin son bir saatteki mesaj sayisi (tum sohbetler). Redis yokken yedek tavan. */
async function recentUserMessageCount(db: Executor, userId: number): Promise<number> {
  const result = await db.execute(sql`
    SELECT count(*)::int AS n
      FROM chat_message m
      JOIN conversation c ON c.id = m.conversation_id
     WHERE c.user_id = ${userId}
       AND m.role = 'user'
       AND m.created_at > now() - interval '1 hour'
  `);
  const row = result.rows[0] as { n?: number } | undefined;
  return row?.n ?? 0;
}

/** Testler icin enjekte edilebilir kota islevleri; varsayilan Redis. */
export interface ChatQuotaOptions {
  consume?: QuotaConsumer;
  release?: QuotaReleaser;
}

/**
 * Bir kullanici mesaji = `chat_message` havuzundan 1 (`quota/policy.ts`, saat/
 * gun/hafta/ay). Yalnizca mesaj GERCEKTEN yazilacaksa cagrilir (tekrar,
 * mesgul, dolu, gecersiz girdi harcamaz). Redis erisilemezse bugunku DB
 * saatlik sayimina duser: sohbet kesilmez, tavan yine uygulanir.
 * `consumed`: yazma basarisiz olursa geri verilecek bir Redis harcamasi var mi.
 */
const rateLimited = (window: QuotaWindow | undefined) =>
  window === undefined
    ? { status: "rate_limited" as const }
    : { status: "rate_limited" as const, window };

async function consumeChatMessageQuota(
  db: Executor,
  userId: number,
  options: ChatQuotaOptions,
): Promise<{ allowed: boolean; consumed: boolean; window?: QuotaWindow }> {
  try {
    const consume = options.consume ?? consumeQuota;
    const request = { pool: "chat_message" as const, subject: `user:${userId}` };
    let result = await consume({ ...request, limits: chatMessageLimits() });
    const testLimits = result.allowed ? null : chatTestQuotaLimits(userId);
    if (testLimits) {
      const blocked = result.allowed ? undefined : result.window;
      result = await consume({ ...request, limits: testLimits });
      // Genel sinirin ustundeki her kullanim kayda gecer (karar 0299).
      if (result.allowed) {
        console.info(`[chat] test quota override user=${userId} general_window=${blocked}`);
      }
    }
    if (!result.allowed) return { allowed: false, consumed: false, window: result.window };
    return { allowed: true, consumed: true };
  } catch (error) {
    if (!isRedisUnavailableError(error)) throw error;
    console.error("[chat] message quota store unavailable; hourly db cap applies");
    return {
      allowed: (await recentUserMessageCount(db, userId)) < chatTurnsPerHour(),
      consumed: false,
      window: "hour",
    };
  }
}

async function releaseChatMessageQuota(userId: number, options: ChatQuotaOptions): Promise<void> {
  try {
    await (options.release ?? releaseQuota)({ pool: "chat_message", subject: `user:${userId}` });
  } catch {
    // Iade edilemezse kullanici bir mesaj hakki kaybeder; yazma hatasi zaten donuyor.
  }
}

/** Karar 0078: `preprocessImage` ciktisi (<= 512 KB; DB CHECK ile ayni sinir). */
export interface ChatAttachmentInput {
  bytes: Buffer;
  mimeType: "image/jpeg" | "image/png";
  width: number;
  height: number;
}

export const CHAT_ATTACHMENT_MAX_BYTES = 512 * 1024;
const IMAGE_ONLY_TITLE = "Fotoğrafla arama";

/** Ayni `requestKey` ile gelen ikinci olusturma yeni sohbet acmaz, mevcut olani doner. */
async function findConversationByRequestKey(
  db: Executor,
  userId: number,
  requestKey: string,
): Promise<string | null> {
  const result = await db.execute(sql`
    SELECT c.id
      FROM chat_message m
      JOIN conversation c ON c.id = m.conversation_id
     WHERE c.user_id = ${userId} AND m.client_request_id = ${requestKey} AND m.seq = 1
     LIMIT 1
  `);
  const row = result.rows[0] as { id?: string } | undefined;
  return row?.id ?? null;
}

function validAttachment(attachment: ChatAttachmentInput): boolean {
  return (
    Buffer.isBuffer(attachment.bytes) &&
    attachment.bytes.byteLength >= 1 &&
    attachment.bytes.byteLength <= CHAT_ATTACHMENT_MAX_BYTES &&
    (attachment.mimeType === "image/jpeg" || attachment.mimeType === "image/png") &&
    Number.isInteger(attachment.width) &&
    Number.isInteger(attachment.height) &&
    attachment.width >= 1 &&
    attachment.height >= 1
  );
}

/**
 * Sohbeti, (varsa) gorsel eki ve ilk kullanici mesajini TEK islemde yazar: yarim
 * kalmis sohbet/ek olmaz. Gorsel varsa metin bos olabilir (yalniz fotograf).
 * Ayni `requestKey` mevcut sohbeti doner (cift gonderim ikinci sohbet acmaz).
 */
export async function createConversation(
  db: Database,
  input: {
    userId: number;
    message: string;
    requestKey?: string;
    attachment?: ChatAttachmentInput;
    /** Karar 0343: giristen once gosterilen misafir cevabi; yazilirsa ilk tur icin model cagrilmaz. */
    guestReply?: GuestReply;
  },
  quotaOptions: ChatQuotaOptions = {},
): Promise<CreateConversationResult> {
  const attachment = input.attachment;
  if (attachment && !validAttachment(attachment)) return { status: "invalid_input" };
  const text = cleanUserText(input.message);
  if (text === null && !attachment) return { status: "invalid_input" };
  const requestKey = requestKeyOrNull(input.requestKey);
  const createOnce = async (executor: Executor): Promise<CreateConversationResult> => {
    if (requestKey !== null) {
      const existing = await findConversationByRequestKey(executor, input.userId, requestKey);
      if (existing) return { status: "created", conversationId: existing, reused: true };
    }
    const quota = await consumeChatMessageQuota(executor, input.userId, quotaOptions);
    if (!quota.allowed) return rateLimited(quota.window);
    try {
      return await insertConversation(db, input, text, requestKey, attachment, executor);
    } catch (error) {
      if (quota.consumed) await releaseChatMessageQuota(input.userId, quotaOptions);
      throw error;
    }
  };
  if (requestKey === null) return createOnce(db);
  // Ayni anahtarla es zamanli iki istek ayni sohbeti paylasir: "ara - kota - yaz" sirasi
  // anahtar basina bir islemde ve advisory kilit altinda yapilir. Ikinci istek kilidi
  // bekler, birincinin sohbetini bulur ve kota harcamaz. (`chat_message_request_unique`
  // yeni sohbette ayni `conversation_id` olmadigi icin bunu tek basina engelleyemez.)
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`chat-create:${input.userId}:${requestKey}`}, 0))`,
    );
    return createOnce(tx);
  });
}

function insertConversation(
  db: Database,
  input: { userId: number; guestReply?: GuestReply },
  text: string | null,
  requestKey: string | null,
  attachment: ChatAttachmentInput | undefined,
  executor: Executor = db,
): Promise<CreateConversationResult> {
  // Kilit altindaysak zaten bir islemdeyiz (tx.transaction = savepoint); degilse yeni islem.
  return executor.transaction(async (tx) => {
    const [created] = await tx
      .insert(conversation)
      .values({
        userId: input.userId,
        title: (text ?? IMAGE_ONLY_TITLE).slice(0, 80),
        messageCount: input.guestReply ? 2 : 1,
        currentSearchIntent:
          (input.guestReply?.intent as unknown as Record<string, unknown> | undefined) ?? null,
      })
      .returning({ id: conversation.id });
    if (!created) throw new Error("conversation insert returned no row");
    let payload: Record<string, unknown> | null = null;
    if (attachment) {
      const [stored] = await tx
        .insert(chatAttachment)
        .values({
          conversationId: created.id,
          userId: input.userId,
          mimeType: attachment.mimeType,
          data: attachment.bytes,
          width: attachment.width,
          height: attachment.height,
          sha256: createHash("sha256").update(attachment.bytes).digest("hex"),
        })
        .returning({ id: chatAttachment.id });
      if (!stored) throw new Error("attachment insert returned no row");
      payload =
        text === null ? { attachmentId: stored.id, imageOnly: true } : { attachmentId: stored.id };
    }
    await tx.insert(chatMessage).values({
      conversationId: created.id,
      seq: 1,
      role: "user",
      kind: "text",
      content: text ?? IMAGE_ONLY_CONTENT,
      payload,
      clientRequestId: requestKey,
    });
    if (input.guestReply) {
      await tx.insert(chatMessage).values({
        conversationId: created.id,
        seq: 2,
        role: "assistant",
        kind: "notice",
        content: input.guestReply.content,
        payload: { guestSearch: input.guestReply.search },
      });
    }
    return { status: "created", conversationId: created.id } as const;
  });
}

export interface LoadedChatAttachment {
  mimeType: "image/jpeg" | "image/png";
  data: Buffer;
}

/** Sahiplik sorguda: baskasinin/olmayan/gecersiz kimlik icin `null`. */
export async function loadChatAttachment(
  db: Executor,
  input: { userId: number; attachmentId: string },
): Promise<LoadedChatAttachment | null> {
  if (!isUuid(input.attachmentId)) return null;
  const [row] = await db
    .select({ mimeType: chatAttachment.mimeType, data: chatAttachment.data })
    .from(chatAttachment)
    .where(and(eq(chatAttachment.id, input.attachmentId), eq(chatAttachment.userId, input.userId)));
  return row ?? null;
}

/**
 * Kullanici mesajini ekler. Satir kilidi altinda: son mesaj kullanicinin ise
 * (cevap bekleniyor) ikinci mesaj `busy`; ayni `requestKey` ikinci kez `duplicate`.
 */
export async function submitUserMessage(
  db: Database,
  input: {
    userId: number;
    conversationId: string;
    request: ChatInputRequest;
    requestKey?: string;
    /**
     * Karar 0091: mesajin gorsel eki (metinle ayni mesaj). Yalniz `text` istegiyle birlikte;
     * metin bos olabilir (yalniz fotograf). Ek, mesajla TEK islemde yazilir.
     */
    attachment?: ChatAttachmentInput;
    /**
     * Karar 0211: mesaj gonderilirken aktif olan sonuc sekmesi (`?sirala=`). Yalniz `text`
     * istegiyle ve gecerliyse kullanici mesajinin payload'ina yazilir; bozuk deger sessizce atilir.
     */
    viewTab?: ChatViewTab | null;
  },
  quotaOptions: ChatQuotaOptions = {},
): Promise<SubmitMessageResult> {
  if (!isUuid(input.conversationId)) return { status: "not_found" };
  const requestKey = requestKeyOrNull(input.requestKey);
  const attachment = input.attachment;
  if (attachment && (!validAttachment(attachment) || input.request.kind !== "text")) {
    return { status: "invalid_input" };
  }

  // Kota mesaj yazilacagi kesinlesince (islem icinde, tum kontrollerden sonra)
  // harcanir; yazma basarisiz olursa geri verilir.
  let consumed = false;
  try {
    return await db.transaction(
      async (tx): Promise<SubmitMessageResult> =>
        submitInTx(tx, input, requestKey, quotaOptions, () => {
          consumed = true;
        }),
    );
  } catch (error) {
    if (consumed) await releaseChatMessageQuota(input.userId, quotaOptions);
    throw error;
  }
}

async function submitInTx(
  tx: Tx,
  input: {
    userId: number;
    conversationId: string;
    request: ChatInputRequest;
    attachment?: ChatAttachmentInput;
    viewTab?: ChatViewTab | null;
  },
  requestKey: string | null,
  quotaOptions: ChatQuotaOptions,
  onConsumed: () => void,
): Promise<SubmitMessageResult> {
  const attachment = input.attachment;
  const [row] = await tx
    .select()
    .from(conversation)
    .where(and(eq(conversation.id, input.conversationId), eq(conversation.userId, input.userId)))
    .for("update");
  if (!row) return { status: "not_found" };

  if (requestKey !== null && (await requestKeyExists(tx, row.id, requestKey))) {
    return { status: "duplicate" };
  }

  const [last] = await tx
    .select({ role: chatMessage.role })
    .from(chatMessage)
    .where(and(eq(chatMessage.conversationId, row.id), eq(chatMessage.seq, row.messageCount)));
  if (last?.role === "user") return { status: "busy" };

  const userMessages = await tx.execute(sql`
    SELECT count(*)::int AS n FROM chat_message
     WHERE conversation_id = ${row.id} AND role = 'user'
  `);
  if (
    ((userMessages.rows[0] as { n?: number } | undefined)?.n ?? 0) >=
    MAX_USER_MESSAGES_PER_CONVERSATION
  ) {
    return { status: "conversation_full" };
  }
  if (attachment) {
    const attachments = await tx.execute(sql`
      SELECT count(*)::int AS n FROM chat_attachment WHERE conversation_id = ${row.id}
    `);
    if (
      ((attachments.rows[0] as { n?: number } | undefined)?.n ?? 0) >=
      CHAT_ATTACHMENTS_PER_CONVERSATION
    ) {
      return { status: "image_limit" };
    }
  }

  const pending = parseClarifyQuestion(row.pendingQuestion);
  let kind: "text" | "option" | "skip";
  let content: string;
  let payload: Record<string, unknown> | null = null;
  let imageOnly = false;
  const request = input.request;
  if (request.kind === "text") {
    const text = cleanUserText(request.text);
    if (text === null && !attachment) return { status: "invalid_input" };
    if (request.questionId !== undefined && (!pending || pending.id !== request.questionId)) {
      return { status: "invalid_option" };
    }
    kind = "text";
    content = text ?? IMAGE_ONLY_CONTENT;
    imageOnly = text === null;
    if (pending) payload = { answersQuestion: pending.id };
    const viewTab = parseViewTab(input.viewTab);
    if (viewTab) payload = { ...(payload ?? {}), viewTab };
  } else if (request.kind === "option") {
    // Gecerli secenek sunucuda dogrulanir: istemci etiket ya da deger uyduramaz.
    const picked =
      pending && pending.id === request.questionId ? selectedOptions(pending, request) : null;
    if (!picked || !pending) return { status: "invalid_option" };
    kind = "option";
    content = picked.map((option) => option.label).join(", ");
    payload = {
      questionId: pending.id,
      value: picked[0]?.value ?? "",
      ...(picked.length > 1 ? { values: picked.map((option) => option.value) } : {}),
    };
  } else {
    if (!pending || pending.id !== request.questionId) return { status: "invalid_option" };
    kind = "skip";
    content = "Atla";
    payload = { questionId: pending.id };
  }

  const quota = await consumeChatMessageQuota(tx, input.userId, quotaOptions);
  if (!quota.allowed) return { status: "rate_limited" };
  if (quota.consumed) onConsumed();

  // Ek, kota gectikten sonra ve mesajla ayni islemde yazilir.
  if (attachment) {
    const [stored] = await tx
      .insert(chatAttachment)
      .values({
        conversationId: row.id,
        userId: input.userId,
        mimeType: attachment.mimeType,
        data: attachment.bytes,
        width: attachment.width,
        height: attachment.height,
        sha256: createHash("sha256").update(attachment.bytes).digest("hex"),
      })
      .returning({ id: chatAttachment.id });
    if (!stored) throw new Error("attachment insert returned no row");
    payload = {
      ...(payload ?? {}),
      attachmentId: stored.id,
      ...(imageOnly ? { imageOnly: true } : {}),
    };
  }

  const seq = row.messageCount + 1;
  await tx.insert(chatMessage).values({
    conversationId: row.id,
    seq,
    role: "user",
    kind,
    content,
    payload,
    clientRequestId: requestKey,
  });
  await tx
    .update(conversation)
    .set({ messageCount: seq, lastMessageAt: sql`now()`, updatedAt: sql`now()` })
    .where(eq(conversation.id, row.id));
  return { status: "queued", seq };
}

/**
 * Karar 0283: secilen secenekler, sunucuda soruya karsi dogrulanir. Tek secim her soruda gecerli;
 * `values` yalniz `multi` sorusunda, tekrarsiz ve soruda var olan degerlerle. "Fark etmez"
 * (`any`) secenegi secilirse digerleri atilir: karar yapay zekaya birakilmistir.
 */
export function selectedOptions(
  question: ClarifyQuestion,
  request: { value: string; values?: readonly string[] },
): ClarifyOption[] | null {
  const wanted = request.values && request.values.length > 0 ? request.values : [request.value];
  if (wanted.length > 1 && question.mode !== "multi") return null;
  if (new Set(wanted).size !== wanted.length) return null;
  const picked: ClarifyOption[] = [];
  for (const value of wanted) {
    const option = question.options.find((candidate) => candidate.value === value);
    if (!option) return null;
    picked.push(option);
  }
  const any = picked.find((option) => option.any);
  return any ? [any] : picked;
}

export type RestoreSearchResult =
  | { status: "restored"; seq: number }
  /** Secilen arama zaten konusmanin gecerli aramasi: yeni tur acilmaz (tekrar tiklama). */
  | { status: "already_current" }
  | { status: "duplicate" }
  | { status: "busy" }
  | { status: "rate_limited" }
  | { status: "conversation_full" }
  | { status: "invalid_input" }
  | { status: "not_found" };

/** Geri donus turunun asistan metni; model cagrilmaz (sabit, kullaniciya Turkce). */
export const RESTORE_ASSISTANT_TEXT = "Önceki aramana döndüm; aynı ayrıntılar geçerli.";

/**
 * "Bu aramaya don" (karar 0199): konusmanin ESKI bir arama mesajinin SAKLI niyeti yeni bir tur
 * olarak yeniden aranir. Eski mesajlar degismez (yalnizca ekleme): yeni kullanici mesaji +
 * yeni asistan arama mesaji yazilir, `current_search_intent` o niyete doner. Model cagrilmaz;
 * niyet istemciden gelmez, yalnizca sahibin kendi konusmasindan okunur.
 *
 * Sahiplik `user_id` ile satir kilidi altinda; sira (`seq`) ayni kilit altinda ardisik yazilir.
 * Kota bir kullanici mesaji kadardir (normal mesajla ayni havuz).
 */
export async function restoreSearch(
  db: Database,
  input: { userId: number; conversationId: string; messageSeq: number; requestKey?: string },
  quotaOptions: ChatQuotaOptions = {},
): Promise<RestoreSearchResult> {
  if (!isUuid(input.conversationId)) return { status: "not_found" };
  if (!Number.isInteger(input.messageSeq) || input.messageSeq < 1) {
    return { status: "invalid_input" };
  }
  const requestKey = requestKeyOrNull(input.requestKey);
  let consumed = false;
  try {
    return await db.transaction(async (tx): Promise<RestoreSearchResult> => {
      const [row] = await tx
        .select()
        .from(conversation)
        .where(
          and(eq(conversation.id, input.conversationId), eq(conversation.userId, input.userId)),
        )
        .for("update");
      if (!row) return { status: "not_found" };

      if (requestKey !== null && (await requestKeyExists(tx, row.id, requestKey))) {
        return { status: "duplicate" };
      }
      const [last] = await tx
        .select({ role: chatMessage.role })
        .from(chatMessage)
        .where(and(eq(chatMessage.conversationId, row.id), eq(chatMessage.seq, row.messageCount)));
      const leaseActive = row.processingUntil !== null && row.processingUntil > new Date();
      if (last?.role === "user" || leaseActive) return { status: "busy" };

      const [target] = await tx
        .select({ payload: chatMessage.payload })
        .from(chatMessage)
        .where(
          and(
            eq(chatMessage.conversationId, row.id),
            eq(chatMessage.seq, input.messageSeq),
            eq(chatMessage.role, "assistant"),
            eq(chatMessage.kind, "search"),
          ),
        );
      const intent = parseStoredIntent(
        (target?.payload as Record<string, unknown> | null | undefined)?.intent,
      );
      if (!target || !intent) return { status: "not_found" };

      const current = parseStoredIntent(row.currentSearchIntent);
      if (current && JSON.stringify(current) === JSON.stringify(intent)) {
        return { status: "already_current" };
      }

      const userMessages = await tx.execute(sql`
        SELECT count(*)::int AS n FROM chat_message
         WHERE conversation_id = ${row.id} AND role = 'user'
      `);
      if (
        ((userMessages.rows[0] as { n?: number } | undefined)?.n ?? 0) >=
        MAX_USER_MESSAGES_PER_CONVERSATION
      ) {
        return { status: "conversation_full" };
      }

      const quota = await consumeChatMessageQuota(tx, input.userId, quotaOptions);
      if (!quota.allowed) return { status: "rate_limited" };
      if (quota.consumed) consumed = true;

      const userSeq = row.messageCount + 1;
      const assistantSeq = userSeq + 1;
      await tx.insert(chatMessage).values({
        conversationId: row.id,
        seq: userSeq,
        role: "user",
        kind: "text",
        content: `Önceki aramaya dön: ${intent.query}`.slice(0, USER_MESSAGE_MAX),
        payload: { restoredFromSeq: input.messageSeq },
        clientRequestId: requestKey,
      });
      await tx.insert(chatMessage).values({
        conversationId: row.id,
        seq: assistantSeq,
        role: "assistant",
        kind: "search",
        content: RESTORE_ASSISTANT_TEXT,
        payload: { intent, source: null, restoredFromSeq: input.messageSeq },
      });
      await tx
        .update(conversation)
        .set({
          currentSearchIntent: intent as unknown as Record<string, unknown>,
          pendingQuestion: null,
          messageCount: assistantSeq,
          processingUntil: null,
          lastMessageAt: sql`now()`,
          updatedAt: sql`now()`,
        })
        .where(eq(conversation.id, row.id));
      return { status: "restored", seq: assistantSeq };
    });
  } catch (error) {
    if (consumed) await releaseChatMessageQuota(input.userId, quotaOptions);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Yapilandirilmis aksiyon turu (karar 0233, CHAT_TURN_V3)
// ---------------------------------------------------------------------------

export type ChatActionResult =
  /** Niyet degisti: yeni kullanici + asistan arama mesaji yazildi; model cagrilmadi. */
  | { status: "applied"; seq: number; turnId: string }
  /** Gorunum degisimi: yeni tur yok, cagiran gorunumu acar (tum sonuclar / guncel sonuclar). */
  | { status: "view"; view: "show_all" | "refresh_results" }
  /** Urun araci: yeni tur yok, cagiran araci acar (karsilastirma / benzerleri). */
  | { status: "tool"; tool: "compare" | "similar_to"; productIds: number[] }
  | { status: "rejected"; reason: ActionRejection }
  | { status: "invalid_input" }
  | { status: "duplicate" }
  | { status: "busy" }
  | { status: "rate_limited" }
  | { status: "conversation_full" }
  | { status: "disabled" }
  | { status: "not_found" };

/** Aksiyon turunun asistan metni; model cagrilmaz (sabit; docs/copy.md `chat.action_applied`). */
export const ACTION_ASSISTANT_TEXT = "Tercihini uyguladım.";

/**
 * Yapilandirilmis aksiyon (karar 0233): cip ya da takip onerisi Turkce metne cevrilip modele
 * GITMEZ. Zarf dogrulanir, niyet deterministik guncellenir; `restoreSearch` ile ayni guvenceler
 * (sahiplik + satir kilidi, istek anahtari, mesgul, kota, konusma tavani) altinda yeni kullanici +
 * asistan arama mesaji yazilir. Tur `chat_turn`a `structured_action` olarak dusulur; onceki acik
 * turlar `superseded` olur. Gorunum ve urun araci aksiyonlari mesaj yazmaz, kota tuketmez.
 */
export async function submitChatAction(
  db: Database,
  input: { userId: number; conversationId: string; envelope: unknown; requestKey?: string },
  quotaOptions: ChatQuotaOptions = {},
): Promise<ChatActionResult> {
  if (!isChatTurnV3Enabled()) return { status: "disabled" };
  if (!isUuid(input.conversationId)) return { status: "not_found" };
  const startedAt = performance.now();
  const result = await submitChatActionInner(db, input, quotaOptions);
  if (result.status === "applied") {
    await recordTurnMetric(db, {
      kind: "action",
      turnId: result.turnId,
      route: "structured_action",
      outcome: "ok",
      stageMs: { total: Math.round(performance.now() - startedAt) },
    });
  }
  return result;
}

async function submitChatActionInner(
  db: Database,
  input: { userId: number; conversationId: string; envelope: unknown; requestKey?: string },
  quotaOptions: ChatQuotaOptions,
): Promise<ChatActionResult> {
  const envelope = parseActionEnvelope(input.envelope);
  if (!envelope) return { status: "invalid_input" };
  const requestKey = requestKeyOrNull(input.requestKey);
  let consumed = false;
  try {
    return await db.transaction(async (tx): Promise<ChatActionResult> => {
      const [row] = await tx
        .select()
        .from(conversation)
        .where(
          and(eq(conversation.id, input.conversationId), eq(conversation.userId, input.userId)),
        )
        .for("update");
      if (!row) return { status: "not_found" };
      if (requestKey !== null && (await requestKeyExists(tx, row.id, requestKey))) {
        return { status: "duplicate" };
      }
      const [last] = await tx
        .select({ role: chatMessage.role })
        .from(chatMessage)
        .where(and(eq(chatMessage.conversationId, row.id), eq(chatMessage.seq, row.messageCount)));
      const leaseActive = row.processingUntil !== null && row.processingUntil > new Date();
      if (last?.role === "user" || leaseActive) return { status: "busy" };

      // Gecerli niyetin turu: son asistan arama mesajindan onceki kullanici mesaji.
      const latest = await tx.execute<{ seq: number | null }>(sql`
        SELECT max(seq)::int AS seq FROM chat_message
         WHERE conversation_id = ${row.id} AND role = 'assistant' AND kind = 'search'
      `);
      const searchSeq = latest.rows[0]?.seq ?? null;
      const currentStateVersion = searchSeq === null ? null : searchSeq - 1;
      const txDb = tx as unknown as Database;
      const turn =
        currentStateVersion === null ? null : await ensureTurn(txDb, row.id, currentStateVersion);
      if (turn && envelope.action.kind !== "new_search" && envelope.sourceTurnId !== turn.id) {
        return { status: "rejected", reason: "stale" };
      }
      const snapshotIds = turn
        ? await tx.execute<{ product_id: string }>(sql`
            SELECT DISTINCT (e->>'productId')::bigint::text AS product_id
              FROM chat_turn_result r, jsonb_array_elements(r.items) e
             WHERE r.turn_id = ${turn.id}::uuid AND r.state = 'ready'
          `)
        : null;
      const intent = parseStoredIntent(row.currentSearchIntent);
      const verdict = validateAction(envelope, {
        intent,
        currentStateVersion,
        snapshotProductIds: snapshotIds
          ? new Set(snapshotIds.rows.map((r) => Number(r.product_id)))
          : null,
      });
      if (!verdict.ok) return { status: "rejected", reason: verdict.reason };

      const effect = applyAction(intent, envelope.action);
      if (effect.kind === "view") return { status: "view", view: effect.view };
      if (effect.kind === "tool") {
        return { status: "tool", tool: effect.tool, productIds: effect.productIds };
      }
      if (intent && JSON.stringify(intent) === JSON.stringify(effect.intent)) {
        return { status: "rejected", reason: "invalid" };
      }

      const userMessages = await tx.execute(sql`
        SELECT count(*)::int AS n FROM chat_message
         WHERE conversation_id = ${row.id} AND role = 'user'
      `);
      if (
        ((userMessages.rows[0] as { n?: number } | undefined)?.n ?? 0) >=
        MAX_USER_MESSAGES_PER_CONVERSATION
      ) {
        return { status: "conversation_full" };
      }
      const quota = await consumeChatMessageQuota(tx, input.userId, quotaOptions);
      if (!quota.allowed) return { status: "rate_limited" };
      if (quota.consumed) consumed = true;

      const userSeq = row.messageCount + 1;
      const assistantSeq = userSeq + 1;
      await tx.insert(chatMessage).values({
        conversationId: row.id,
        seq: userSeq,
        role: "user",
        kind: "text",
        content: envelope.label.slice(0, USER_MESSAGE_MAX),
        payload: { action: envelope.action, actionSource: envelope.source },
        clientRequestId: requestKey,
      });
      await tx.insert(chatMessage).values({
        conversationId: row.id,
        seq: assistantSeq,
        role: "assistant",
        kind: "search",
        content: ACTION_ASSISTANT_TEXT,
        payload: { intent: effect.intent, source: null, fromAction: envelope.action.kind },
      });
      await tx
        .update(conversation)
        .set({
          currentSearchIntent: effect.intent as unknown as Record<string, unknown>,
          pendingQuestion: null,
          messageCount: assistantSeq,
          processingUntil: null,
          lastMessageAt: sql`now()`,
          updatedAt: sql`now()`,
        })
        .where(eq(conversation.id, row.id));

      await supersedeOlderTurns(txDb, row.id, userSeq);
      const created = await ensureTurn(txDb, row.id, userSeq);
      const lease = await acquireTurnLease(txDb, created.id, "action", 30);
      if (lease) {
        await transitionTurn(
          txDb,
          lease,
          {
            route: "structured_action",
            intent: effect.intent as unknown as Record<string, unknown>,
            assistantMessageSeq: assistantSeq,
            state: "done",
            outcome: "ok",
          },
          { kind: "done", payload: { route: "structured_action", action: envelope.action.kind } },
        );
      }
      return { status: "applied", seq: assistantSeq, turnId: created.id };
    });
  } catch (error) {
    if (consumed) await releaseChatMessageQuota(input.userId, quotaOptions);
    throw error;
  }
}

async function requestKeyExists(
  db: Executor,
  conversationId: string,
  requestKey: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: chatMessage.id })
    .from(chatMessage)
    .where(
      and(
        eq(chatMessage.conversationId, conversationId),
        eq(chatMessage.clientRequestId, requestKey),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// Tur isleme
// ---------------------------------------------------------------------------

export type ProcessTurnResult =
  | { status: "answered"; source: "model" | "fallback"; action: "clarify" | "search" | "answer" }
  /** Baska bir tur bu sohbeti isliyor; cagiran biraz sonra tekrar bakar. */
  | { status: "busy" }
  /** Cevaplanmamis kullanici mesaji yok. */
  | { status: "idle" }
  | { status: "not_found" }
  | { status: "provider_error"; code: LlmErrorCode | "unknown" };

function transcriptText(message: ChatMessageView): string {
  if (message.role === "user") {
    return message.kind === "skip" ? "(soruyu atladı)" : message.content;
  }
  if (message.kind === "clarify" && message.question) {
    const options = message.question.options.map((option) => option.label).join(" / ");
    return `${message.content} [soru: ${message.question.title}; seçenekler: ${options}]`;
  }
  return message.content;
}

/** Son kullanici mesajindan once, aralarinda `search` olmadan sorulan art arda soru sayisi. */
export function countTrailingClarifications(messages: readonly ChatMessageView[]): number {
  let count = 0;
  for (let i = messages.length - 2; i >= 0; i--) {
    const message = messages[i];
    if (message?.role !== "assistant") continue;
    if (message.kind === "clarify") count++;
    else break;
  }
  return count;
}

function toInterpretRequest(
  view: ConversationView,
  decision: ImageContextDecision,
  image: ChatImageInput | null = null,
): InterpretRequest | null {
  const last = view.messages.at(-1);
  if (last?.role !== "user") return null;
  const pending = view.pendingQuestion;
  let input: UserInput;
  if (last.kind === "option" && pending) {
    input = {
      kind: "option",
      questionId: pending.id,
      value: last.value ?? "",
      label: last.content,
    };
  } else if (last.kind === "skip") {
    input = { kind: "skip", questionId: pending?.id ?? null };
  } else {
    input = { kind: "text", text: last.content };
  }
  // Karar 0091: gorsel yalnizca karar verilen mesaja EKLENIR (`hasImage`); diger gorselli
  // mesajlar, kayitli ozetleri varsa onunla temsil edilir.
  const summaries = new Map<string, string>();
  for (const message of view.messages) {
    if (message.role === "assistant" && message.imageSummary) {
      summaries.set(message.imageSummary.attachmentId, message.imageSummary.text);
    }
  }
  const messages: TranscriptMessage[] = view.messages.map((message, index) => {
    const base = { role: message.role, kind: message.kind, text: transcriptText(message) };
    if (message.role !== "user" || !message.attachmentId) return base;
    if (image && index === decision.ownerIndex) return { ...base, hasImage: true };
    const summary = summaries.get(message.attachmentId);
    return summary ? { ...base, imageSummary: summary } : base;
  });
  const previousIntents = previousTopicIntents(
    view.messages.map((message) =>
      message.role === "assistant" && message.kind === "search" ? message.intent : null,
    ),
    view.currentIntent,
  );
  return {
    messages,
    currentIntent: view.currentIntent,
    ...(previousIntents.length > 0 ? { previousIntents } : {}),
    pendingQuestion: pending ? { id: pending.id, title: pending.title } : null,
    clarifyCount: countTrailingClarifications(view.messages),
    input,
    image,
  };
}

/**
 * Karar 0078/0091: modele eklenecek gorsel. `decideContextImage` EN SON gorselli
 * kullanici mesajini secer ve gorselin gonderilip gonderilmeyecegine karar verir
 * (kendi turu, kayitli ozet yoksa ya da atif varsa). Pencere disina cikarsa eklenmez.
 */
async function loadContextImage(
  db: Executor,
  userId: number,
  decision: ImageContextDecision,
): Promise<ChatImageInput | null> {
  if (!isChatImageEnabled() || !decision.sendImage || !decision.attachmentId) return null;
  try {
    const loaded = await loadChatAttachment(db, { userId, attachmentId: decision.attachmentId });
    return loaded
      ? { mimeType: loaded.mimeType, dataBase64: loaded.data.toString("base64") }
      : null;
  } catch {
    // Ek okunamadi: tur metinle surer; sohbet kesilmez.
    return null;
  }
}

async function releaseLease(db: Executor, conversationId: string): Promise<void> {
  await db
    .update(conversation)
    .set({ processingUntil: null })
    .where(eq(conversation.id, conversationId));
}

/**
 * Cevaplanmamis son kullanici mesajini yorumlar ve asistan mesajini yazar.
 * Asla firlatmaz; beklenmeyen hata `provider_error/unknown` olur ve kira birakilir.
 */
export async function processPendingTurn(
  db: Database,
  input: ProcessTurnInput,
): Promise<ProcessTurnResult> {
  return (await processPendingTurnDetailed(db, input)).result;
}

export interface ProcessTurnInput {
  userId: number;
  conversationId: string;
  interpreter: ChatInterpreter;
  leaseSeconds?: number;
  /** Testler icin; varsayilan atomik Redis saglayici butcesi. */
  budget?: ProviderBudgetHooks;
  /** Testler icin; varsayilan Redis kullanici tur sayaci (`allowTurnRun`). */
  turnQuota?: QuotaConsumer;
  /** Testler icin; varsayilan ortam anahtarlariyla arastirma modelleri (karar 0275). */
  researchRuntime?: ResearchRuntime | null;
  /** Testler icin (karar 0322): sahte saglayici, oturum deposu ve bayrak ortami. Uretimde verilmez. */
  liveDeps?: LiveTurnDeps & { advisor?: Partial<LiveAdvisorDeps> };
}

/**
 * Mesaj kotasi (`chat_message`) yazimi sinirlar; `runTurnAction` ise `provider_error`
 * sonrasi tekrar cagrilabilir ve her cagri yeni bir Gemini denemesi demektir.
 * Sinirlar `chatTurnRunLimits`te. Sayac erisilemezse kullanici engellenmez
 * (global gunluk tavan yine gecerli).
 */
async function allowTurnRun(userId: number, consumer?: QuotaConsumer): Promise<boolean> {
  try {
    const result = await (consumer ?? consumeQuota)({
      pool: "chat_message",
      subject: `turn:${userId}`,
      limits: chatTurnRunLimits(),
    });
    return result.allowed;
  } catch (error) {
    if (!isRedisUnavailableError(error)) console.error("[sohbet] tur sayaci hatasi");
    return true;
  }
}

interface ChatProviderBudget {
  modelAllowed: boolean;
  /** Redis ayirmasi; yedek DB sayiminda `null` (kesinlestirilecek bir sey yok). */
  reservation: ProviderBudgetReservation | null;
}

/**
 * Gunluk saglayici tavani (`CHAT_DAILY_CALL_CAP`, tum kullanicilar): bir turun
 * en fazla deneme sayisi kadar (`CHAT_CLIENT_OPTIONS.maxAttempts`) Redis'te
 * atomik ayrilir; model cagrisindan sonra gercek deneme sayisina cekilir.
 * Redis erisilemezse eski davranis: `api_usage` gunluk sayimi (sinirli,
 * esanlilikta az tasabilir); sohbet kesilmez, tavan dolunca yedek cevap.
 */
async function chatProviderBudget(
  db: Database,
  hooks: ProviderBudgetHooks | undefined,
): Promise<ChatProviderBudget> {
  try {
    const budget = await (hooks?.reserve ?? reserveProviderBudget)({
      operation: CHAT_TURN_OPERATION,
      amount: CHAT_CLIENT_OPTIONS.maxAttempts,
      cap: CHAT_DAILY_CALL_CAP,
    });
    return budget.allowed
      ? { modelAllowed: true, reservation: budget.reservation }
      : { modelAllowed: false, reservation: null };
  } catch (error) {
    if (!isRedisUnavailableError(error)) throw error;
    console.error("[chat] provider budget store unavailable; daily db count applies");
    const callsToday = await providerCallsToday(db, new Date(), CHAT_TURN_OPERATION);
    return { modelAllowed: callsToday < CHAT_DAILY_CALL_CAP, reservation: null };
  }
}

/** Takip mesaji aramayi degistirmiyor mu (ayni sorgu ve kosullar). */
function sameSearch(current: SearchIntent, update: SearchIntentPatch): boolean {
  const merged = mergeSearchIntent(current, update);
  return merged !== null && intentHash(merged) === intentHash(current);
}

/**
 * Karar 0270: sorunun soruldugu sonuc blogunun snapshot'i (son `search` mesajinin turu + aktif
 * sekme). Niyet o bloktan beri degistiyse, snapshot yoksa ya da okunamazsa `null` (canli yol).
 */
async function answerSnapshot(
  db: Database,
  conversationId: string,
  view: ConversationView,
  tab: ChatViewTab,
): Promise<SnapshotRow | null> {
  const block = [...view.messages]
    .reverse()
    .find((m) => m.role === "assistant" && m.kind === "search");
  if (!block || block.role !== "assistant" || block.kind !== "search") return null;
  const intent = view.currentIntent;
  if (!block.intent || !intent || intentHash(block.intent) !== intentHash(intent)) return null;
  try {
    return await findAnswerSnapshot(db, { conversationId, searchSeq: block.seq, tab, intent });
  } catch (error) {
    console.error(
      "[sohbet] answer snapshot unavailable",
      error instanceof Error ? error.name : "unknown",
    );
    return null;
  }
}

/** Atiflari model turune, checkpoint yazilmadan ONCE ekler; yalniz dogrulanan cevaba. */
/**
 * Karar 0308: modelin ham rehber parcalarini sunucu bagimsiz denetler. Gosterilen urun basliklari
 * (kayitli tur sonucundan) yapisal ortusme icin kullanilir; reddedilenlerin yalniz nedeni loglanir.
 */
async function resolveGuidance(
  db: Database,
  outcome: InterpretationOutcome,
  conversationId: string,
  view: ConversationView,
  tab: ChatViewTab,
  research: object | null,
  comparing: boolean,
): Promise<string[]> {
  if (outcome.kind !== "turn" || !outcome.guidance?.length) return [];
  if (
    !guidanceApplies({
      kind: outcome.kind,
      fallbackReason: outcome.fallbackReason,
      action: outcome.turn.action,
      research: research !== null,
      comparing,
      answerUsable:
        outcome.turn.action === "answer" ? outcome.turn.answer?.validated === true : true,
    })
  ) {
    return [];
  }
  let shownTitles: string[] = [];
  try {
    const seen = view.currentIntent ? await answerSnapshot(db, conversationId, view, tab) : null;
    if (seen) shownTitles = factsFromSnapshot(seen).facts.map((fact) => fact.title);
  } catch {
    shownTitles = [];
  }
  const { segments: checked, rejected } = validateGuidance(outcome.guidance, { shownTitles });
  if (rejected.length > 0) console.info("[sohbet] guidance dropped", rejected.join(","));
  // Karar 0312: Director rehberi de daha önce verilenle örtüşüyorsa gösterilmez (yalnız Composer'da vardı).
  const segments = dropRepeatedGuidance(checked, await loadEarlierGuidance(db, conversationId));
  if (segments.length < checked.length) {
    console.info("[sohbet] guidance dropped repeated", checked.length - segments.length);
  }
  return segments;
}

function withAnswerReferences(
  outcome: InterpretationOutcome,
  references: AnswerReferences | null,
): InterpretationOutcome {
  if (!references || outcome.kind !== "turn" || outcome.turn.action !== "answer") return outcome;
  const answer = outcome.turn.answer as { validated?: boolean; paragraphs?: AnswerParagraph[] };
  const cited = answer.validated ? citedReferences(references, answer.paragraphs ?? []) : null;
  if (!cited) return outcome;
  return { ...outcome, turn: { ...outcome.turn, answer: { ...answer, ...cited } } };
}

/**
 * Karar 0203: sayfanin gosterdigi aramanin (saklı niyet, varsayilan siralama) ilk <=8 urunu. Model
 * cagrisi YOK; hata/zaman asimi/yakin-sonuc modunda bos doner (cevap gerceksiz verilmez).
 */
async function loadResultFacts(
  db: Database,
  intent: SearchIntent,
  sort: SortMode,
): Promise<ResultFact[]> {
  try {
    const result = await searchByIntent(db, intent, { pageSize: RESULT_FACT_LIMIT, sort });
    if (result.outcome.mode !== "results") return [];
    return toResultFacts(result.outcome.items);
  } catch {
    return [];
  }
}

/** Yazilan cevabin istemcide hemen gosterilebilen on izlemesi (kalici kayit sunucudadir). */
export interface AssistantPreview {
  seq: number;
  /** `research` (karar 0348): cevap araştırmayla yazılacak; metin geçicidir, gösterilmez. */
  kind: "clarify" | "search" | "answer" | "research";
  content: string;
  /** `clarify`: sorulan sorunun başlığı; istemci metindeki kopyasını göstermez. */
  questionTitle?: string;
}

export interface DetailedTurnResult {
  result: ProcessTurnResult;
  preview: AssistantPreview | null;
  timings: ChatTimings;
}

/**
 * `processPendingTurn` + olcumler + cevabin on izlemesi. Davranis ayni: atomik
 * kira (tek UPDATE ... RETURNING, sahiplik WHERE'de), kira altinda bagimsiz
 * okumalar tek turda, Gemini islem DISINDA, cevap tek islemde.
 */
export async function processPendingTurnDetailed(
  db: Database,
  input: ProcessTurnInput,
): Promise<DetailedTurnResult> {
  const timer = createChatTimer();
  const captured: { preview: AssistantPreview | null; metric: TurnMetricCapture | null } = {
    preview: null,
    metric: null,
  };
  // Karar 0374: süren işlerin kısa ömürlü kaydı; kullanıcı mesajı okununca dolar.
  const progress: ProgressContext = {
    userId: input.userId,
    conversationId: input.conversationId,
    userMessageSeq: null,
    epoch: null,
    searchStage: "catalog",
  };
  const result = await runWithProgress(progress, () =>
    runPendingTurn(
      db,
      input,
      timer,
      (value) => {
        captured.preview = value;
      },
      (metric) => {
        captured.metric = metric;
      },
    ),
  );
  const timings = timer.finish();
  logChatTimings("turn", result.status, timings);
  // Karar 0244: yalniz modelin ya da yedegin calistigi turlar (mesgul/bos degil).
  if (captured.metric && (result.status === "answered" || result.status === "provider_error")) {
    await recordTurnMetric(db, {
      kind: "turn",
      ...captured.metric,
      outcome: result.status === "answered" ? result.action : result.status,
      stageMs: stageMsFromTimings(timings),
    });
  }
  return { result, preview: result.status === "answered" ? captured.preview : null, timings };
}

/**
 * Kural 9: her HTTP denemesi (basarisiz olanlar dahil) bir `api_usage` satiri. Yanit
 * yazimindan ayri bir yazim; gecici DB hatasina karsi bir kez daha denenir. Yine de
 * basarisizsa turu bozmaz (kullanici cevabini alir) ama hata gorunur olur.
 */
function turnUsageRows(userId: number, calls: readonly LlmCall[]) {
  return calls.map((call) => ({
    sessionId: null,
    userId,
    operation: CHAT_TURN_OPERATION,
    modelVersion: call.modelVersion,
    units: call.usage?.totalTokens ?? 0,
    // Karar 0082: tahmini liste fiyati; bilinmeyen 0 = "fiyatlanmamis".
    costMicros: llmCallCostMicros(call),
    cacheHit: false,
    // Karar 0244: HTTP denemesinin suresi.
    latencyMs: call.latencyMs ?? null,
  }));
}

/** Karar 0233: checkpoint bicimi; yalniz basarili model turu, cagri ayrintisi YOK. */
const CHECKPOINT_VERSION = 1;
/** `chat_turn.intent` CHECK 8 KB; pay birakilir. Buyuk cevap checkpoint'lenmez (yeniden cagri). */
const CHECKPOINT_MAX_BYTES = 7000;

export function turnCheckpointOf(outcome: InterpretationOutcome): Record<string, unknown> | null {
  if (outcome.kind !== "turn") return null;
  const payload = {
    checkpoint: CHECKPOINT_VERSION,
    // Karar 0374 / kural 3: model çıktısı tur kaydında durur; sohbet mesajına yazılmaz.
    ...(outcome.opening ? { opening: outcome.opening } : {}),
    turn: outcome.turn,
    source: outcome.source,
    fallbackReason: outcome.fallbackReason,
    modelVersion: outcome.modelVersion,
    ...(outcome.need ? { need: outcome.need } : {}),
  };
  return Buffer.byteLength(JSON.stringify(payload), "utf8") <= CHECKPOINT_MAX_BYTES
    ? (payload as unknown as Record<string, unknown>)
    : null;
}

/** Checkpoint'ten model cagrisi olmadan yeniden kurulan sonuc (cagrilar zaten `api_usage`ta). */
export function outcomeFromCheckpoint(raw: unknown): InterpretationOutcome | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  if (value.checkpoint !== CHECKPOINT_VERSION) return null;
  const turn = value.turn as { action?: unknown } | undefined;
  if (!turn || !["clarify", "search", "answer", "reply"].includes(turn.action as string))
    return null;
  if (value.source !== "model" && value.source !== "fallback") return null;
  return {
    kind: "turn",
    turn: value.turn as ModelTurn,
    source: value.source,
    fallbackReason: (value.fallbackReason ?? null) as Extract<
      InterpretationOutcome,
      { kind: "turn" }
    >["fallbackReason"],
    calls: [],
    modelVersion: typeof value.modelVersion === "string" ? value.modelVersion : "unknown",
    ...(parseNeed(value) ? { need: parseNeed(value) as Need } : {}),
    ...(parseOpening(value) ? { opening: parseOpening(value) as string } : {}),
  };
}

async function recordTurnUsage(
  db: Database,
  userId: number,
  calls: readonly LlmCall[],
): Promise<number | null> {
  if (calls.length === 0) return null;
  const rows = turnUsageRows(userId, calls);
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const inserted = await db.insert(apiUsage).values(rows).returning({ id: apiUsage.id });
      return inserted.at(-1)?.id ?? null;
    } catch (error) {
      if (attempt === 2) {
        console.error(
          "[sohbet] api_usage yazilamadi",
          error instanceof Error ? error.name : "unknown",
        );
      }
    }
  }
  return null;
}

interface TurnMetricCapture {
  turnId: string | null;
  route: string;
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
}

async function runPendingTurn(
  db: Database,
  input: ProcessTurnInput,
  timer: ReturnType<typeof createChatTimer>,
  setPreview: (preview: AssistantPreview) => void,
  setMetric: (metric: TurnMetricCapture) => void = () => {},
): Promise<ProcessTurnResult> {
  if (!isUuid(input.conversationId)) return { status: "not_found" };
  const lease = input.leaseSeconds ?? CHAT_LEASE_SECONDS;

  // Atomik kira: ayni anda tek tur. Sure dolmus kira (cokmus is) yeniden alinabilir.
  // RETURNING tum satiri doner: ayri bir sohbet okumasi gerekmez.
  const acquired = await timer.time("claim_turn", () =>
    db
      .update(conversation)
      .set({ processingUntil: sql`now() + make_interval(secs => ${lease})` })
      .where(
        and(
          eq(conversation.id, input.conversationId),
          eq(conversation.userId, input.userId),
          or(isNull(conversation.processingUntil), lt(conversation.processingUntil, sql`now()`)),
        ),
      )
      .returning(),
  );
  const claimed = acquired[0];
  if (!claimed) {
    const [exists] = await db
      .select({ id: conversation.id })
      .from(conversation)
      .where(and(eq(conversation.id, input.conversationId), eq(conversation.userId, input.userId)));
    return exists ? { status: "busy" } : { status: "not_found" };
  }

  // Saglayici butcesi: ayrildiysa tur bitmeden MUTLAKA gercek deneme sayisina
  // cekilir (model hic cagrilmadiysa 0 = tam iade). `null` = bilinmiyor
  // (beklenmeyen hata): ayirma oldugu gibi kalir, eksik sayilmaz.
  let budget: ChatProviderBudget | null = null;
  let attempts: number | null = 0;
  let answerTab: ChatViewTab = "secilen";
  let settled = false;
  const settleBudget = async () => {
    if (settled || !budget?.reservation || attempts === null) return;
    settled = true;
    await (input.budget?.settle ?? settleProviderBudget)(budget.reservation, attempts).catch(() =>
      console.error("[chat] provider budget settle failed"),
    );
  };

  try {
    const needRouting = isNeedRoutingEnabled(input.userId);
    // Birbirine bagimli degil, tek tur: mesajlar, gunluk tavan, sozluk isitma (aramadan once).
    const [rows, providerBudget, lexicon] = await Promise.all([
      timer.time("load_context", () => loadMessageRows(db, claimed.id)),
      timer.time("provider_limit", () => chatProviderBudget(db, input.budget)),
      timer.time("lexicon", () => loadLexiconCached(db)).catch(() => undefined),
    ]);
    budget = providerBudget;
    const view = buildView(claimed, rows);
    // Decision 0411: a restricted request ends here, before link, live search or model. Earlier
    // restricted messages are blanked so that no follow-up can search them again.
    const latest = view.messages.at(-1);
    if (latest?.role === "user") {
      const verdict = classifyAdultText(latest.content);
      const clarify = verdict === "ambiguous" && latest.content.trim().split(/\s+/).length === 1;
      if (verdict === "restricted" || clarify) {
        await settleBudget();
        return await persistAdultNotice(
          clarify ? ADULT_CLARIFY_TEXT : adultRefusal(latest.content),
          latest.seq,
        );
      }
    }
    view.messages = view.messages.map((message) =>
      message.role === "user" && isRestrictedText(message.content)
        ? { ...message, content: "" }
        : message,
    );
    const progress = progressContext();
    if (progress) {
      progress.userMessageSeq =
        [...view.messages].reverse().find((m) => m.role === "user")?.seq ?? null;
    }

    // Karar 0090: bayrak aciksa baglanti iceren mesaj (ya da bir link referansinin
    // takibi) modele GITMEDEN burada cevaplanir; bayrak kapaliyken bu blok yoktur.
    if (isChatLinkEnabled() && isFeatureUser("CHAT_LINK_USERS", input.userId)) {
      const lastMessage = view.messages.at(-1);
      if (lastMessage?.role === "user") {
        // Ayrilan butce, link turunun gercek model denemesine cekilir: hata olursa
        // bilinmiyor (`null`, ayirma oldugu gibi kalir); link degilse model yok (0).
        attempts = null;
        const endLink = extractChatLink(lastMessage.content).found ? beginStage("link") : () => {};
        const plan = await timer
          .time("link_turn", () =>
            planLinkTurn(db, {
              userId: input.userId,
              conversationId: claimed.id,
              messages: view.messages.map((message) => ({
                role: message.role,
                kind: message.kind,
                content: message.content,
                ...(message.role === "user"
                  ? { attachmentId: message.attachmentId ?? null }
                  : { link: message.kind === "notice" ? (message.link ?? null) : null }),
              })),
              lastSeq: lastMessage.seq,
              modelAllowed: providerBudget.modelAllowed,
              interpreter: input.interpreter,
            }),
          )
          .finally(endLink);
        attempts = plan ? plan.calls.length : 0;
        if (plan) {
          const linkTokens = tokenTotals(plan.calls);
          setMetric({
            turnId: null,
            route: "link",
            modelCalls: plan.calls.length,
            inputTokens: linkTokens.input,
            outputTokens: linkTokens.output,
          });
          await settleBudget();
          return await persistLinkTurn(plan, lastMessage.seq);
        }
      }
    }

    // Karar 0322 (Faz C-2): kullanici ACIKCA internette urun aramasi istediyse (bayrak: CHAT_LIVE_SEARCH, varsayilan
    // kapali) model cagrilmadan cevaplanir; katalog yetersizliginden GENEL otomatik tetikleme YOKTUR (dar istisna: karar 0357, `live-auto.ts`).
    if (isChatLiveEnabledFor(input.userId, input.liveDeps?.env)) {
      const lastMessage = view.messages.at(-1);
      if (lastMessage?.role === "user") {
        const liveMessages = view.messages.map((message) => ({
          role: message.role,
          content: message.content,
          live:
            message.role === "assistant" && message.kind === "notice"
              ? (message.live ?? null)
              : null,
        }));
        // Karar 0342 (kapali pilot): ikinci el istegi ilan sitelerinde aranir; model yok.
        // Karar 0344: niyet yonlendirmesi acikken bu ve internet aramasi model niyeti onayladiktan SONRA kosar.
        const listingPlan = needRouting
          ? null
          : await timer.time("live_turn", () =>
              planSecondHandTurn(
                db,
                {
                  userId: input.userId,
                  conversationId: claimed.id,
                  messages: liveMessages,
                  intent: view.currentIntent,
                  shown: shownCatalogProducts,
                },
                { store: defaultLiveSessionStore(), ...input.liveDeps },
              ),
            );
        if (listingPlan) {
          attempts = 0;
          await settleBudget();
          return await persistLiveTurn(listingPlan, lastMessage.seq);
        }
        // Karar 0324: once harici sonuclarin TAKIBI ("ilk ikisini karsilastir", "siyah olanlari goster"); model ve
        // saglayici YOK. Takip degilse null ve asagidaki yeni internet aramasina/normal akisa dusulur.
        const followPlan = await timer.time("live_turn", () =>
          planLiveFollowUp(
            {
              userId: input.userId,
              conversationId: claimed.id,
              // Ilan kartlari karsilastirma/suzgec takibine girmez (karar 0342).
              messages: liveMessages.map((m) =>
                m.live?.kind === "secondhand" ? { ...m, live: null } : m,
              ),
            },
            {
              store: defaultLiveSessionStore(),
              ...input.liveDeps,
              // Karar 0324: "hangisini almalıyım" gibi isteklerde mevcut danışman (tur başına en çok 1 çağrı; kapalıysa modelsiz).
              runAdvisor: (entryId) =>
                runLiveAdvisor(
                  db,
                  { userId: input.userId, conversationId: claimed.id, entryId },
                  {
                    store: input.liveDeps?.store ?? defaultLiveSessionStore(),
                    ...(input.liveDeps?.env ? { env: input.liveDeps.env } : {}),
                    ...input.liveDeps?.advisor,
                  },
                ),
              catalogSources: async () => {
                const seen = await answerSnapshot(db, claimed.id, view, answerTab);
                return seen ? catalogCompareSources(itemsFromSnapshot(seen)) : [];
              },
            },
          ),
        );
        const livePlan =
          followPlan ??
          (needRouting
            ? null
            : await timer.time("live_turn", () =>
                planLiveTurn(
                  db,
                  {
                    userId: input.userId,
                    conversationId: claimed.id,
                    messages: liveMessages,
                    intent: view.currentIntent,
                  },
                  { store: defaultLiveSessionStore(), ...input.liveDeps },
                ),
              ));
        if (livePlan) {
          // Model cagrilmadi: ayrilan saglayici butcesi tam iade.
          attempts = 0;
          await settleBudget();
          return await persistLiveTurn(livePlan, lastMessage.seq);
        }
      }
    }

    const decision = decideContextImage(view.messages, CHAT_CONTEXT_MESSAGES);
    const image = await loadContextImage(db, input.userId, decision);
    const maybeRequest = toInterpretRequest(view, decision, image);
    if (!maybeRequest) {
      await releaseLease(db, input.conversationId);
      return { status: "idle" };
    }
    // Yedek yol icin "baska ana alan" sinyali: mevcut merkezi sozluk (karar 0133), yeni sozluk yok.
    const requestBase: InterpretRequest = lexicon
      ? {
          ...maybeRequest,
          categoryOf: (text) => {
            const path = parseQueryText(text, lexicon).filters.category_path;
            return typeof path === "string" && path !== "" ? path : null;
          },
        }
      : maybeRequest;
    // Karar 0308: genel rehber ayni model cagrisinda istenir (ek cagri yok); yalniz bayrak + izinli kullanici.
    // Karar 0336: fotografli istekte genel rehber istenmez (ek cagri degil; ayni cagrinin ciktisi).
    const imageTurn = isImageTurn(view.messages);
    const guidanceOn = !imageTurn && isChatGuidanceEnabled(input.userId);
    // Karar 0312: modele daha önce verilen rehber de girer ("zaten verildi, tekrar etme").
    const earlierGuidance = guidanceOn ? await loadEarlierGuidance(db, claimed.id) : [];
    const requestWithoutFacts: InterpretRequest = guidanceOn
      ? {
          ...requestBase,
          guidance: true,
          ...(earlierGuidance.length > 0 ? { earlierGuidance } : {}),
        }
      : requestBase;
    // Karar 0203: sonuc cevabi pilotu. Yalniz bayrak + izinli kullanici + mevcut niyet + sonuc sorusu
    // gibi bir mesaj varsa katalogdan en cok 8 urun gercegi okunur (aksi halde ek sorgu YOK).
    // Karar 0211: gercekler kullanicinin mesaji gonderdigi andaki AKTIF sekmenin siralamasiyla
    // okunur; cevapta anilan urunler ekrandaki kartlarla ayni olur.
    const uxV2 = isChatUxV2Enabled();
    const lastUserMessage = [...view.messages].reverse().find((m) => m.role === "user");
    answerTab = resolveViewTab(
      lastUserMessage?.role === "user" ? (lastUserMessage.viewTab ?? null) : null,
      view.currentIntent ?? { sort: null },
      { uxV2 },
    );
    // Karar 0270 (`CHAT_ANSWER_PRODUCT_REFS`): kullanicinin gordugu turun snapshot'i varsa gercekler
    // ONDAN gelir (yeniden arama yok) ve urun atiflari kurulur; yoksa bugunku canli yol, atifsiz.
    let resultFacts: ResultFact[] = [];
    let answerReferences: AnswerReferences | null = null;
    // Karar 0272: adiyla yeni bir model karsilastirmasi isteniyorsa gosterilen urunlerden cevap
    // yazilmaz (diger model hic aranmamis olabilir); tur arama olur. Model cagrisi sayisi degismez.
    const priorTexts = view.messages
      .flatMap((m) => (m.role === "user" && m.kind === "text" ? [m.content] : []))
      .reverse()
      .slice(1, 1 + COMPARISON_HISTORY);
    const named =
      requestWithoutFacts.input.kind === "text"
        ? comparisonOptions(requestWithoutFacts.input.text, {
            query: view.currentIntent?.query ?? "",
            earlier: priorTexts,
          })
        : null;
    const comparing = named?.every(hasModel) ? named : null;
    // Karar 0273/0275: mesaj arastirma yonlendiricisine gidecekse karar yorumdan sonra, tum
    // baglamla verilir; dogrudan soru/cevap turlarinda baslik tabanli sonuc cevabi yazilmaz.
    const researchText =
      requestWithoutFacts.input.kind === "text"
        ? requestWithoutFacts.input.text
        : requestWithoutFacts.input.kind === "option"
          ? requestWithoutFacts.input.label
          : "Soruyu atliyorum, bildiklerinle devam et.";
    // Karar 0312: tek karar noktası yorumlayıcıdır (Director); regex ön süzgeci ve ayrı yönlendirici yoktur.
    const directorOn = isDirectorEnabled(input.userId);
    if (
      !comparing &&
      isChatAnswerEnabled(input.userId) &&
      requestWithoutFacts.input.kind === "text" &&
      view.currentIntent !== null &&
      looksLikeResultQuestion(requestWithoutFacts.input.text)
    ) {
      const snapshot =
        isChatAnswerProductRefsEnabled() && isChatTurnV3Enabled()
          ? await answerSnapshot(db, claimed.id, view, answerTab)
          : null;
      if (snapshot) {
        const built = factsFromSnapshot(await advisorOrderedSnapshot(db, input.userId, snapshot));
        resultFacts = built.facts;
        answerReferences = built.references;
      } else {
        resultFacts = await loadResultFacts(db, view.currentIntent, factSortFor(answerTab, uxV2));
      }
    }
    // Karar 0312: kayıtlı katalog kanıtı (gösterilen ürünler) ve araştırma kullanılabilirliği aynı çağrıya girer.
    let directorShown: string[] = [];
    let researchAvailable = false;
    if (directorOn) {
      try {
        const seenForDirector = view.currentIntent
          ? await answerSnapshot(db, claimed.id, view, answerTab)
          : null;
        const directorFacts = seenForDirector
          ? factsFromSnapshot(await advisorOrderedSnapshot(db, input.userId, seenForDirector)).facts
          : view.currentIntent
            ? await loadResultFacts(db, view.currentIntent, factSortFor(answerTab, uxV2))
            : [];
        directorShown = directorFacts.map(shownLine);
      } catch {
        directorShown = [];
      }
      researchAvailable =
        isChatResearchEnabled(input.userId) &&
        (input.researchRuntime !== undefined ? input.researchRuntime : researchRuntime()) !== null;
    }
    const request: InterpretRequest = {
      ...(resultFacts.length > 0 ? { ...requestWithoutFacts, resultFacts } : requestWithoutFacts),
      ...(directorOn ? { director: { shown: directorShown, researchAvailable } } : {}),
      ...(isChatOpeningEnabled(input.userId) ? { opening: true } : {}),
      // Karar 0344: yetenekler her turda bu hesabin gercek erisiminden kurulur.
      ...(needRouting
        ? {
            capabilities: chatCapabilities({
              kind: "user",
              userId: input.userId,
              researchAvailable: directorOn && researchAvailable,
            }),
          }
        : {}),
    };
    const lastSeq = view.messages.at(-1)?.seq ?? 0;
    // Kilit/islem YOK: kira yalnizca bir satir isaretidir; model cagrisi DB'yi tutmaz.
    let modelAllowed = providerBudget.modelAllowed;
    let blockedReason: "daily_cap" | "turn_limit" = "daily_cap";
    if (modelAllowed && !(await allowTurnRun(input.userId, input.turnQuota))) {
      modelAllowed = false;
      blockedReason = "turn_limit";
    }
    // Karar 0233 (`CHAT_TURN_V3`): tur kaydi + checkpoint. Kayda ulasilamazsa eski yol aynen.
    let turnLease: TurnLease | null = null;
    let checkpointed: InterpretationOutcome | null = null;
    let checkpointUsageId: number | null = null;
    if (isChatTurnV3Enabled() && lastSeq > 0) {
      try {
        const turnRow = await ensureTurn(db, claimed.id, lastSeq);
        checkpointed = outcomeFromCheckpoint(turnRow.intent);
        checkpointUsageId = turnRow.intentUsageId;
        if (!turnRow.finished) {
          turnLease = await acquireTurnLease(db, turnRow.id, `turn:${process.pid}`, lease);
          if (turnLease && progress) progress.epoch = turnLease.epoch;
          if (turnLease) await supersedeOlderTurns(db, claimed.id, lastSeq);
        }
      } catch (error) {
        console.error(
          "[sohbet] turn record unavailable",
          error instanceof Error ? error.name : "unknown",
        );
        turnLease = null;
        checkpointed = null;
      }
    }

    let outcome: InterpretationOutcome;
    let usageId: number | null;
    if (checkpointed) {
      // Model yaniti onceki denemede alinmis ve kaydedilmis: Gemini TEKRAR cagrilmaz.
      attempts = 0;
      await settleBudget();
      outcome = checkpointed;
      usageId = checkpointUsageId;
    } else {
      if (turnLease && modelAllowed) {
        const begin = await beginModelCall(db, turnLease).catch(() => "ok" as const);
        if (begin === "cap") {
          // Checkpoint oncesi cokme tekrari tavana ulasti: deterministik yedek, yeni cagri yok.
          modelAllowed = false;
          blockedReason = "turn_limit";
        }
      }
      attempts = null;
      // Karar 0374: fotoğraflı turda katalog araması benzer ürün aramasıdır.
      if (request.image && progress) progress.searchStage = "similar";
      const call = () => interpretTurn(input.interpreter, request, { modelAllowed, blockedReason });
      const interpreted = withAnswerReferences(
        await timer.time("gemini", () =>
          // Karar 0374: model çağrılmayacaksa aşama yazılmaz.
          modelAllowed ? withStage(request.image ? "image" : "interpret", call) : call(),
        ),
        answerReferences,
      );
      outcome = interpreted;
      attempts = interpreted.calls.length;
      await settleBudget();
      // Kural 9: ucret olustu; satirlar yanit yazimindan BAGIMSIZ ve hemen yazilir. Checkpoint
      // varsa ayni islemde (kira kaybedilse de maliyet yazilir).
      const checkpoint = turnLease ? turnCheckpointOf(interpreted) : null;
      if (turnLease && checkpoint) {
        const saved = await checkpointIntent(
          db,
          turnLease,
          checkpoint,
          turnUsageRows(input.userId, interpreted.calls),
          { kind: "stage", payload: { stage: "interpreted" } },
        ).catch(() => null);
        usageId = saved
          ? saved.usageId
          : await recordTurnUsage(db, input.userId, interpreted.calls);
      } else {
        usageId = await recordTurnUsage(db, input.userId, interpreted.calls);
      }
      const failureLog = chatTurnFailureLog(interpreted);
      if (failureLog) console.error(failureLog);
    }

    // Karar 0335: atlama/secenek cevabi yeni konu acmaz.
    if (outcome.kind === "turn") {
      const kept = keepTopicOnAnswer(outcome.turn, request.input.kind, view.pendingQuestion);
      if (kept !== outcome.turn) outcome = { ...outcome, turn: kept };
      // Karar 0349: atlama turunda yer tutucu sorgu ("genel urunler") aranmaz.
      const written = [...view.messages]
        .reverse()
        .find((m) => m.role === "user" && m.kind === "text" && m.content !== IMAGE_ONLY_CONTENT);
      const grounded = groundSkipQuery(
        outcome.turn,
        request.input.kind,
        view.pendingQuestion,
        view.currentIntent?.query ?? null,
        written?.content ?? null,
      );
      if (grounded !== outcome.turn) outcome = { ...outcome, turn: grounded };
    }

    // Karar 0340: benzer urun aramasi genel kalir; yazilmayan marka/renk filtre olmaz.
    // Decision 0411: what the model read from a photo or a paraphrase goes through the same rules.
    if (
      outcome.kind === "turn" &&
      outcome.turn.action === "search" &&
      [outcome.turn.intent.query, outcome.turn.imageSummary].some(isRestrictedText)
    ) {
      await settleBudget();
      return await persistAdultNotice(adultRefusal(latest?.content ?? ""), latest?.seq ?? 0);
    }

    if (imageTurn && outcome.kind === "turn" && outcome.turn.action === "search") {
      const last = [...view.messages].reverse().find((m) => m.role === "user" && m.kind === "text");
      const intent = relaxPhotoIntent(outcome.turn.intent, last?.content ?? "");
      if (intent !== outcome.turn.intent)
        outcome = { ...outcome, turn: { ...outcome.turn, intent } };
    }

    // Netlestirme cevabindan (secenek/atlama) sonra sorgu cevaba indirgenip urun adi kaybolmasin.
    if (
      outcome.kind === "turn" &&
      outcome.turn.action === "search" &&
      view.currentIntent === null &&
      (request.input.kind === "option" || request.input.kind === "skip") &&
      outcome.turn.intent.query !== undefined
    ) {
      const topic = [...view.messages]
        .reverse()
        // Yalniz gorsel gonderilen mesajin yer tutucu metni sorguya eklenmez (karar 0335).
        .find((m) => m.role === "user" && m.kind === "text" && m.content !== IMAGE_ONLY_CONTENT);
      if (topic && typeof topic.content === "string") {
        const anchored = anchorQueryToTopic(outcome.turn.intent.query, topic.content);
        if (anchored !== outcome.turn.intent.query) {
          outcome = {
            ...outcome,
            turn: { ...outcome.turn, intent: { ...outcome.turn.intent, query: anchored } },
          };
        }
      }
    }

    // Karar 0344: ikinci el ilan ve internet aramasi, model urun istendigini soyledikten sonra (ek model cagrisi yok).
    if (
      needRouting &&
      !imageTurn &&
      outcome.kind === "turn" &&
      outcome.turn.action === "search" &&
      outcome.source === "model" &&
      request.input.kind === "text" &&
      isChatLiveEnabledFor(input.userId, input.liveDeps?.env)
    ) {
      const plan = await planUnderstoodLiveTurn(
        outcome.need ?? null,
        mergeSearchIntent(view.currentIntent, outcome.turn.intent),
      );
      if (plan) {
        console.info("[sohbet] need", JSON.stringify({ need: outcome.need, action: "live" }));
        const tokens = tokenTotals(outcome.calls);
        setMetric({
          turnId: turnLease?.turnId ?? null,
          route: "free_text",
          modelCalls: outcome.calls.length,
          inputTokens: tokens.input,
          outputTokens: tokens.output,
        });
        const result = await persistLiveTurn(plan, lastSeq);
        if (turnLease) await closeTurn(turnLease, result);
        return result;
      }
    }

    // Plan F2 netlestirme kapisi (`CHAT_CLARIFY_POLICY`): ek model cagrisi yok; hata olursa model turu aynen.
    // Karar 0283: `CHAT_CLARIFY_V2=on` iken tek karar noktasi (`decideNextStep`) bu kapinin yerini
    // alir; `shadow`da eski kapi calisir, yeni karar yalniz izlenir.
    const v2Mode = clarifyV2ModeFor(input.userId);
    const policyMode = v2Mode === "on" ? "off" : clarifyPolicyMode();
    const ledger = v2Mode === "off" ? null : buildLedger(ledgerEventsFromMessages(view.messages));
    if (
      policyMode !== "off" &&
      outcome.kind === "turn" &&
      !(imageTurn && outcome.turn.action === "search")
    ) {
      try {
        const path =
          request.input.kind === "text" ? (request.categoryOf?.(request.input.text) ?? null) : null;
        const profile = await loadFacetProfile(db, path);
        const gated = gateTurn({ turn: outcome.turn, request, profile, mode: policyMode });
        console.info(clarifyGateLog(policyMode, outcome.turn, gated));
        if (gated.turn !== outcome.turn)
          outcome = { ...outcome, turn: gated.turn, source: "fallback" };
      } catch (error) {
        console.error(
          "[sohbet] clarify policy unavailable",
          error instanceof Error ? error.name : "unknown",
        );
      }
    }

    // Karar 0312: araştırma kararı Director `research` hamlesidir (yorumlayıcı çağrısı içinde).
    let research: {
      question: string;
      floor: null;
      decided: ResearchDecision;
    } | null = null;
    // Karar 0348: danışman yalnız Director istediğinde çalışır; yedek turda karar yoktur.
    let evaluate: boolean | null = null;
    let guidanceSegments: string[] = [];
    // Karar 0308: rehber acikken engellemeyen (arama ile birlikte bekleyen) soru.
    let softQuestion: ClarifyQuestion | null = null;
    // Karar 0312: Director tek karar noktası. Hamleler sunucunun bildiğiyle sınanır; araştırma yalnız
    // geçerli `research` hamlesiyle başlar (yönlendirici çağrısı yok: tur başına yorumlayıcı + Composer).
    // Gösterilen ürünlerin karşılaştırması da araştırma olabilir (karar 0348): `answer` turunda yalnız o hamle.
    if (
      directorOn &&
      outcome.kind === "turn" &&
      (outcome.turn.action !== "answer" || researchMove(outcome.moves ?? []) !== null)
    ) {
      const verdict = validateMoves(outcome.moves ?? [], {
        researchAvailable,
        action: outcome.turn.action,
        shownCount: directorShown.length,
        factsProvided: resultFacts.length > 0,
      });
      const rm = researchMove(verdict.moves);
      console.info(
        "[sohbet] route",
        JSON.stringify({
          router: "director",
          moves: verdict.moves.map((m) => [m.move, m.depth, m.focus].filter(Boolean).join(":")),
          dropped: verdict.dropped,
          reason: rm?.reason ?? verdict.moves[0]?.reason ?? null,
          shown: directorShown.length,
          intent: outcome.turn.action,
          source: outcome.source,
          ...(needRouting ? { need: outcome.need ?? null } : {}),
        }),
      );
      // Karar 0344: niyet arastirmaysa ve arastirma acik ama hamle eksikse soz bosa dusmez: hafif kapsam.
      const promised = outcome.need === "web_research" && outcome.turn.action === "reply";
      const scope = rm?.depth ?? (promised && researchAvailable ? "light" : undefined);
      if (outcome.source === "model") evaluate = wantsEvaluation(verdict.moves);
      if (scope && isResearchable(researchText)) {
        const target =
          outcome.turn.action === "search"
            ? mergeSearchIntent(view.currentIntent, outcome.turn.intent)
            : view.currentIntent;
        research = {
          question: (rm?.question && isResearchable(rm.question)
            ? rm.question
            : researchText
          ).slice(0, 1000),
          floor: null,
          decided: {
            depth: scope,
            reason: rm?.reason ?? "web_research",
            ...(needRouting ? { assessProducts: true } : {}),
            ...(rm?.focus
              ? {
                  focus: rm.focus,
                  reference: rm.reference ?? "",
                  models: rm.models ?? [],
                  criteria: rm.criteria ?? [],
                  queries: rm.queries ?? [],
                }
              : {}),
            constraints: constraintsOfIntent(target),
          },
        };
      } else if (scope && promised && outcome.turn.action === "reply") {
        // Kisisel veri suzgeci: arastirilmayacak bir soru icin "arastiriyorum" denmez.
        outcome = { ...outcome, turn: { ...outcome.turn, message: HONEST_TEXT.filtered } };
      }
    }

    // Karar 0354: fotografli aramada karsilastirma/kanit karari yoksa arastirma fotograftan kurulur.
    if (
      !research &&
      imageTurn &&
      researchAvailable &&
      outcome.kind === "turn" &&
      outcome.source === "model" &&
      outcome.turn.action === "search"
    ) {
      const written = [...view.messages]
        .reverse()
        .find((m) => m.role === "user" && m.kind === "text")?.content;
      const text = typeof written === "string" && written !== IMAGE_ONLY_CONTENT ? written : "";
      const intent = mergeSearchIntent(view.currentIntent, outcome.turn.intent);
      const photo = intent ? photoResearch(intent, isResearchable(text) ? text : "") : null;
      if (photo && isResearchable(photo.question)) {
        const { question, ...focus } = photo;
        research = {
          question: question.slice(0, 1000),
          floor: null,
          decided: {
            reason: "photo",
            ...focus,
            constraints: constraintsOfIntent(intent),
          },
        };
        evaluate = false;
      }
    }

    // Karar 0356: gosterilen listeden secim isteyen devam sorusu yeni aramaya donusmez; liste ortak
    // danismana gider. Listede olmayan model aniliyorsa arastirma yolu aynen kalir.
    if (
      directorOn &&
      outcome.kind === "turn" &&
      outcome.source === "model" &&
      request.input.kind === "text" &&
      view.currentIntent &&
      isChatAdvisorEnabled(input.userId) &&
      (outcome.turn.action === "answer" ||
        outcome.turn.action === "reply" ||
        (outcome.turn.action === "search" &&
          sameSearch(view.currentIntent, outcome.turn.intent))) &&
      asksAboutShown({
        // Cevap eyleminde yonetmen blogu atlanir; amac hamlelerden okunur. Dogrulanamayan liste
        // cevabi genel metne dusmez, danismana gider.
        wantsAdvice:
          evaluate === true ||
          wantsEvaluation(outcome.moves ?? []) ||
          (outcome.turn.action === "answer" && outcome.turn.answer?.validated !== true),
        compare:
          research?.decided.focus === "compare" ? { models: research.decided.models ?? [] } : null,
        shown: directorShown,
      })
    ) {
      const snapshot = isChatTurnV3Enabled()
        ? await answerSnapshot(db, claimed.id, view, answerTab)
        : null;
      const advised = snapshot
        ? await adviseShown(db, {
            userId: input.userId,
            text: request.input.text,
            intent: view.currentIntent,
            snapshot,
          }).catch(() => null)
        : null;
      console.info("[sohbet] advise_shown", JSON.stringify({ advised: advised !== null }));
      if (advised) {
        outcome = { ...outcome, turn: { action: "answer", ...advised }, guidance: [] };
        research = null;
        evaluate = null;
      }
    }

    // Karar 0283: tek karar noktasi. Arastirma karari verildiyse soru sorulmaz (bilgi yeterli).
    if (ledger && !research && outcome.kind === "turn" && outcome.turn.action !== "answer") {
      try {
        const turn = outcome.turn;
        const target =
          turn.action === "search"
            ? mergeSearchIntent(view.currentIntent, turn.intent)
            : view.currentIntent;
        const profile = target ? await loadIntentFacetProfile(db, target) : null;
        const step = decideNextStep({ turn, request, profile, ledger, imageTurn });
        console.info(nextStepLog(v2Mode, turn, step));
        if (v2Mode === "on") {
          const soft = isChatGuidanceEnabled(input.userId) ? softAsk(step, turn, request) : null;
          if (soft) {
            outcome = { ...outcome, turn: soft.turn, source: "fallback" };
            softQuestion = soft.question;
          } else if (step.turn !== turn) {
            outcome = { ...outcome, turn: step.turn, source: "fallback" };
          }
        }
      } catch (error) {
        console.error(
          "[sohbet] clarify v2 unavailable",
          error instanceof Error ? error.name : "unknown",
        );
      }
    }

    // Karar 0272: adlari belli iki modelin karsilastirmasi icin soru sorulmaz, aranir.
    // Eş belirsizse (tek model) modelin sorusu korunur: tahmin edilmez.
    if (
      ((comparing && comparing.length >= 2) || research) &&
      outcome.kind === "turn" &&
      outcome.turn.action !== "search" &&
      // Karar 0344: bilgi/arastirma cevabi urun aramasina cevrilmez.
      outcome.turn.action !== "reply" &&
      // Karar 0356: modelin verdigi cevap atilip arama yapilmaz.
      outcome.turn.action !== "answer"
    ) {
      const clarified = outcome.turn.action === "clarify";
      if (clarified || research) {
        outcome = {
          ...outcome,
          source: "fallback",
          turn: {
            action: "search",
            message: "Aramanı güncelledim.",
            // Yalnız sorgu değişir; kullanıcının fiyat, renk gibi koşulları korunur.
            intent: {
              reset: false,
              clear: false,
              remove: [],
              // Araştırma turunda arama değişmez: önceki niyet, araştırma tamamlanamazsa gösterilir.
              ...(research && view.currentIntent
                ? {}
                : {
                    query: (
                      comparing?.join(" ") ??
                      (research
                        ? (parseComparison(research.question)?.join(" ") ?? research.question)
                        : "")
                    ).slice(0, CHAT_LIMITS.queryChars),
                  }),
            },
          },
        };
      }
    }

    // Karar 0374: cümle yalnız TÜM sunucu kapılarından sonra ve tur gerçekten aramaysa yayımlanır; soruya dönen
    // ya da arama yanında soru soran turda gösterilmez.
    if (
      progress &&
      outcome.kind === "turn" &&
      outcome.source === "model" &&
      outcome.turn.action === "search" &&
      !softQuestion &&
      outcome.opening
    ) {
      const intent = mergeSearchIntent(view.currentIntent, outcome.turn.intent);
      const opening = validateOpening(outcome.opening, {
        userTexts: view.messages.filter((m) => m.role === "user").map((m) => m.content),
        numbers: [intent?.priceMin, intent?.priceMax],
      });
      console.info("[sohbet] opening", JSON.stringify({ shown: opening !== null }));
      if (opening) publishOpening(progress, opening);
    }

    const turnTokens = tokenTotals(outcome.calls);
    setMetric({
      turnId: turnLease?.turnId ?? null,
      route:
        request.resultFacts && request.resultFacts.length > 0 ? "product_question" : "free_text",
      modelCalls: outcome.calls.length,
      inputTokens: turnTokens.input,
      outputTokens: turnTokens.output,
    });

    try {
      // Cevaptan ONCE kuyruklanir: asistan mesaji gorundugunde kosu satiri hazirdir. Cevap
      // yazilmazsa satir hic yurutulmez (yurutme yalniz cizilen mesajdan tetiklenir).
      if (research && outcome.kind === "turn") {
        await queueResearchRun(db, {
          userId: input.userId,
          conversationId: input.conversationId,
          userSeq: lastSeq,
          assistantSeq: lastSeq + 1,
          ...research,
        }).catch(() => console.error("[sohbet] research queue failed"));
      }
      // Karar 0308: rehber, yalniz kaydedildikten sonra gorunur; once sunucu bagimsiz denetler.
      guidanceSegments = await resolveGuidance(
        db,
        outcome,
        claimed.id,
        view,
        answerTab,
        research,
        // Karar 0344: aramasiz cevapta karsilastirma blogu yoktur, rehber cevabin govdesidir.
        (comparing?.length ?? 0) >= 2 &&
          !(outcome.kind === "turn" && outcome.turn.action === "reply"),
      );
      // Karar 0356: urunleri danisman degerlendirirken ayrica genel bilgi paragrafi yazilmaz.
      if (
        outcome.kind === "turn" &&
        outcome.turn.action === "search" &&
        isChatAdvisorEnabled(input.userId)
      ) {
        guidanceSegments = [];
      }
      const result = await persistTurn();
      if (turnLease) {
        // Arastirma ve soru turunda urun on hesabi yok: gecici sonuc gosterilmez.
        if (!research) await prefetchResults(turnLease, result);
        await closeTurn(turnLease, result);
      }
      return result;
    } finally {
      // Tur sonucu basina tek hata olayi (karar 0099), `api_usage` satirina bagli. Yanit
      // yazimi basarisiz olsa da model hatasi gercektir; kayit sinirli sureli, asla
      // firlatmaz ve kullanici yanitini etkilemez.
      await recordModelFailure(db, {
        failure: failureFromChatTurn(outcome),
        operation: CHAT_TURN_OPERATION,
        surface: "chat",
        modelVersion: outcome.modelVersion,
        apiUsageId: usageId,
      });
    }

    /** Son arama turunda gösterilen ürünler (sıralarıyla); "bunun" gibi göndermeler için. */
    async function shownCatalogProducts() {
      const tab = resolveViewTab(null, view.currentIntent ?? { sort: null }, {
        uxV2: isChatUxV2Enabled(),
      });
      const seen = await answerSnapshot(db, input.conversationId, view, tab);
      return seen
        ? itemsFromSnapshot(seen)
            .slice(0, 8)
            .map((item) => ({ title: item.title, brandName: item.brandName }))
        : [];
    }

    /** Karar 0344: ikinci el ilan ya da internet aramasi, yalniz model bu niyeti bildirdiyse; degilse `null` (katalog). */
    async function planUnderstoodLiveTurn(need: Need | null, intent: SearchIntent | null) {
      const base = {
        userId: input.userId,
        conversationId: input.conversationId,
        messages: view.messages.map((message) => ({
          role: message.role,
          content: message.content,
          live:
            message.role === "assistant" && message.kind === "notice"
              ? (message.live ?? null)
              : null,
        })),
        intent,
      };
      const deps = { store: defaultLiveSessionStore(), ...input.liveDeps };
      // "Hangi ürün?" sorusunun cevabı model ürün araması dese de ilan aramasına döner.
      const asked = [...base.messages].reverse().find((m) => m.role === "assistant");
      if (
        need === "second_hand" ||
        (asked?.live?.kind === "secondhand" && asked.live.status === "no_context")
      ) {
        const listing = await timer.time("live_turn", () =>
          planSecondHandTurn(
            db,
            {
              ...base,
              requested: need === "second_hand",
              previousIntent: view.currentIntent,
              shown: shownCatalogProducts,
            },
            deps,
          ),
        );
        if (listing || need === "second_hand") return listing;
      }
      if (need !== "web_product_search") return null;
      return timer.time("live_turn", () => planLiveTurn(db, { ...base, requested: true }, deps));
    }

    /** Canli arastirma turu (karar 0322): model yok; `api_usage` saglayici katmaninda yazilir. */
    function persistLiveTurn(
      plan: NonNullable<Awaited<ReturnType<typeof planLiveTurn>>>,
      answeredSeq: number,
    ): Promise<ProcessTurnResult> {
      return timer.time("persist", () =>
        db.transaction(async (tx): Promise<ProcessTurnResult> => {
          const [row] = await tx
            .select()
            .from(conversation)
            .where(eq(conversation.id, input.conversationId))
            .for("update");
          if (!row) return { status: "not_found" };
          if (row.messageCount !== answeredSeq) {
            await releaseLease(tx, row.id);
            return { status: "idle" };
          }
          const seq = row.messageCount + 1;
          await tx.insert(chatMessage).values({
            conversationId: row.id,
            seq,
            role: "assistant",
            kind: "notice",
            content: plan.content,
            payload: { live: plan.live },
          });
          await tx
            .update(conversation)
            .set({
              messageCount: seq,
              processingUntil: null,
              lastMessageAt: sql`now()`,
              updatedAt: sql`now()`,
            })
            .where(eq(conversation.id, row.id));
          setPreview({ seq, kind: "search", content: plan.content });
          return { status: "answered", source: "fallback", action: "search" };
        }),
      );
    }

    /** Link turu: tek islem, model degil `api_usage` yalnizca Faz 5 cagrisi varsa. */
    function persistAdultNotice(content: string, answeredSeq: number): Promise<ProcessTurnResult> {
      return db.transaction(async (tx): Promise<ProcessTurnResult> => {
        const [row] = await tx
          .select()
          .from(conversation)
          .where(eq(conversation.id, input.conversationId))
          .for("update");
        if (!row) return { status: "not_found" };
        if (row.messageCount !== answeredSeq) {
          await releaseLease(tx, row.id);
          return { status: "idle" };
        }
        const seq = row.messageCount + 1;
        await tx.insert(chatMessage).values({
          conversationId: row.id,
          seq,
          role: "assistant",
          kind: "notice",
          content,
          payload: {},
        });
        await tx
          .update(conversation)
          .set({
            pendingQuestion: null,
            messageCount: seq,
            processingUntil: null,
            lastMessageAt: sql`now()`,
            updatedAt: sql`now()`,
          })
          .where(eq(conversation.id, row.id));
        setPreview({ seq, kind: "answer", content });
        return { status: "answered", source: "fallback", action: "answer" };
      });
    }

    function persistLinkTurn(
      plan: NonNullable<Awaited<ReturnType<typeof planLinkTurn>>>,
      answeredSeq: number,
    ): Promise<ProcessTurnResult> {
      return timer.time("persist", () =>
        db.transaction(async (tx): Promise<ProcessTurnResult> => {
          const [row] = await tx
            .select()
            .from(conversation)
            .where(eq(conversation.id, input.conversationId))
            .for("update");
          if (!row) return { status: "not_found" };
          if (plan.calls.length > 0) {
            await tx.insert(apiUsage).values(
              plan.calls.map((call) => ({
                sessionId: null,
                userId: input.userId,
                operation: CHAT_TURN_OPERATION,
                modelVersion: call.modelVersion,
                units: call.usage?.totalTokens ?? 0,
                costMicros: llmCallCostMicros(call),
                cacheHit: false,
              })),
            );
          }
          // Bu arada baska bir tur cevap yazdiysa (kira dolmasi) ikinci cevap yazilmaz.
          if (row.messageCount !== answeredSeq) {
            await releaseLease(tx, row.id);
            return { status: "idle" };
          }
          const seq = row.messageCount + 1;
          await tx.insert(chatMessage).values({
            conversationId: row.id,
            seq,
            role: "assistant",
            kind: "notice",
            content: plan.content,
            payload: { link: plan.link },
          });
          await tx
            .update(conversation)
            .set({
              // Yeni link bekleyen soruyu cevaplanmis sayar; takip turu soruya dokunmaz.
              ...(plan.kind === "refinement" ? {} : { pendingQuestion: null }),
              messageCount: seq,
              processingUntil: null,
              lastMessageAt: sql`now()`,
              updatedAt: sql`now()`,
            })
            .where(eq(conversation.id, row.id));
          setPreview({ seq, kind: "search", content: plan.content });
          return { status: "answered", source: "fallback", action: "search" };
        }),
      );
    }

    /**
     * Karar 0247 (aşamalı yanıt): arama turunda varsayılan sekmenin sonucu tur KAPANMADAN hesaplanır;
     * akış "searching" ve "results" olaylarını gösterir, sayfa açıldığında snapshot hazırdır.
     * Yalnız `CHAT_SSE=on` ve internet araması KAPALIYKEN: web internet aramasını yalnız snapshot'ı
     * kendisi hesapladığında başlatır, ön hesap onu bastırmamalı. Hata turu etkilemez.
     */
    async function prefetchResults(lease: TurnLease, result: ProcessTurnResult): Promise<void> {
      if (result.status !== "answered" || result.action !== "search") return;
      if (
        !isChatSseEnabled() ||
        (isWebSearchEnabled() && isFeatureUser("WEB_SEARCH_USERS", input.userId))
      )
        return;
      try {
        await transitionTurn(
          db,
          lease,
          { state: "searching" },
          {
            kind: "stage",
            payload: { stage: "searching" },
          },
        );
        const [row] = await db
          .select({ intent: conversation.currentSearchIntent })
          .from(conversation)
          .where(eq(conversation.id, input.conversationId));
        const intent = parseStoredIntent(row?.intent);
        if (!intent) return;
        const loaded = await loadTurnSearch(db, {
          conversationId: input.conversationId,
          assistantSeq: lastSeq + 1,
          tab: "secilen",
          intent,
          sort: "balanced",
          semanticShadow: true,
        });
        await transitionTurn(
          db,
          lease,
          {},
          {
            kind: "results",
            payload: { count: loaded.result.outcome.items.length },
          },
        );
      } catch (error) {
        console.error("[sohbet] prefetch failed", error instanceof Error ? error.name : "unknown");
      }
    }

    /** Karar 0233: tur kaydini kapatir; hata kullanici yanitini etkilemez. */
    async function closeTurn(turnLeaseValue: TurnLease, result: ProcessTurnResult): Promise<void> {
      const answered = result.status === "answered";
      const outcomeName: TurnOutcome = answered
        ? result.action === "clarify"
          ? "clarify"
          : result.action === "answer"
            ? "answered"
            : "ok"
        : "failed";
      await transitionTurn(
        db,
        turnLeaseValue,
        {
          route:
            request.resultFacts && request.resultFacts.length > 0
              ? "product_question"
              : "free_text",
          state: answered ? "done" : "failed",
          outcome: outcomeName,
          ...(answered ? { assistantMessageSeq: lastSeq + 1 } : {}),
        },
        { kind: "done", payload: { outcome: outcomeName } },
      ).catch(() => console.error("[sohbet] turn close failed"));
    }

    function persistTurn(): Promise<ProcessTurnResult> {
      return timer.time("persist", () =>
        db.transaction(async (tx): Promise<ProcessTurnResult> => {
          const [row] = await tx
            .select()
            .from(conversation)
            .where(eq(conversation.id, input.conversationId))
            .for("update");
          if (!row) return { status: "not_found" };

          if (outcome.kind === "provider_error") {
            await releaseLease(tx, row.id);
            return { status: "provider_error", code: outcome.code };
          }
          // Bu arada baska bir tur cevap yazdiysa (kira dolmasi) ikinci cevap yazilmaz.
          if (row.messageCount !== lastSeq) {
            await releaseLease(tx, row.id);
            return { status: "idle" };
          }

          let turn = outcome.turn;
          let source = outcome.source;
          const secondaryTerms = outcome.secondaryTerms;
          let merged: SearchIntent | null = null;
          if (turn.action === "search") {
            merged = mergeSearchIntent(view.currentIntent, turn.intent);
            if (merged === null) {
              // Dogrulayici bunu zaten yakalar; son savunma.
              turn = fallbackTurnAfterNewTopic(request, turn.intent);
              source = "fallback";
              merged =
                turn.action === "search"
                  ? mergeSearchIntent(view.currentIntent, turn.intent)
                  : null;
            }
            if (merged === null) {
              await releaseLease(tx, row.id);
              return { status: "provider_error", code: "unknown" };
            }
            // Karar 0305: son aramayi sunucu kurmus olsa da modelin alt tur sozcukleri korunur.
            if (secondaryTerms) merged = { ...merged, secondaryTerms };
          }

          // Karar 0091: gorsel bu istege eklendiyse modelin urettigi ozet saklanir (kural 3).
          const summaryPayload =
            image && decision.attachmentId && turn.imageSummary && source === "model"
              ? { imageSummary: { attachmentId: decision.attachmentId, text: turn.imageSummary } }
              : {};
          const seq = row.messageCount + 1;
          if (turn.action === "clarify") {
            await tx.insert(chatMessage).values({
              conversationId: row.id,
              seq,
              role: "assistant",
              kind: "clarify",
              content: turn.message,
              payload: {
                question: turn.question,
                source,
                ...(guidanceSegments.length > 0 ? { guidance: guidanceSegments } : {}),
                ...summaryPayload,
              },
            });
            await tx
              .update(conversation)
              .set({
                pendingQuestion: turn.question as unknown as Record<string, unknown>,
                messageCount: seq,
                processingUntil: null,
                lastMessageAt: sql`now()`,
                updatedAt: sql`now()`,
              })
              .where(eq(conversation.id, row.id));
            setPreview({
              seq,
              kind: "clarify",
              content: turn.message,
              ...(turn.question ? { questionTitle: turn.question.title } : {}),
            });
            return { status: "answered", source, action: "clarify" };
          }

          if (turn.action === "reply") {
            // Karar 0344: aramasiz cevap. Onceki sonuclar ve `current_search_intent` aynen kalir.
            await tx.insert(chatMessage).values({
              conversationId: row.id,
              seq,
              role: "assistant",
              kind: "notice",
              content: turn.message,
              payload: {
                reply: { need: turn.need },
                source,
                ...(guidanceSegments.length > 0 ? { guidance: guidanceSegments } : {}),
                ...summaryPayload,
              },
            });
            await tx
              .update(conversation)
              .set({
                pendingQuestion: null,
                messageCount: seq,
                processingUntil: null,
                lastMessageAt: sql`now()`,
                updatedAt: sql`now()`,
              })
              .where(eq(conversation.id, row.id));
            setPreview({ seq, kind: "answer", content: turn.message });
            return { status: "answered", source, action: "answer" };
          }

          if (turn.action === "answer") {
            // Karar 0203: sonuc cevabi. Arama bloğu/niyet DEGISMEZ (`current_search_intent` aynen kalir);
            // cevap (dogrulanan paragraflar + alintilar ya da modelsiz ozet) sohbet mesajidir (kural 3).
            await tx.insert(chatMessage).values({
              conversationId: row.id,
              seq,
              role: "assistant",
              kind: "notice",
              content: turn.message.slice(0, 2000) || "-",
              // Karar 0211: cevabin hangi sekmenin sirasina gore yazildigi (sekme degisince etiket).
              payload: {
                answer: turn.answer,
                source,
                answerTab,
                ...(guidanceSegments.length > 0 ? { guidance: guidanceSegments } : {}),
              },
            });
            await tx
              .update(conversation)
              .set({
                pendingQuestion: null,
                messageCount: seq,
                processingUntil: null,
                lastMessageAt: sql`now()`,
                updatedAt: sql`now()`,
              })
              .where(eq(conversation.id, row.id));
            setPreview({ seq, kind: "answer", content: turn.message });
            return { status: "answered", source, action: "answer" };
          }

          // Karar 0336: sorulmayan sorunun secenekleri sonuclarin altinda oneri olur.
          const suggestions =
            imageTurn && turn.action === "search"
              ? imageSuggestions(turn.suggestedQuestion?.question.options)
              : [];

          await tx.insert(chatMessage).values({
            conversationId: row.id,
            seq,
            role: "assistant",
            kind: "search",
            content: turn.message,
            payload: {
              intent: merged,
              source,
              fallbackReason: outcome.fallbackReason,
              ...(evaluate === null ? {} : { evaluate: evaluate && !research }),
              ...(softQuestion ? { question: softQuestion } : {}),
              ...(suggestions.length > 0 ? { suggestions } : {}),
              ...(guidanceSegments.length > 0 ? { guidance: guidanceSegments } : {}),
              ...summaryPayload,
            },
          });
          await tx
            .update(conversation)
            .set({
              currentSearchIntent: merged as unknown as Record<string, unknown>,
              pendingQuestion: softQuestion as unknown as Record<string, unknown> | null,
              messageCount: seq,
              processingUntil: null,
              lastMessageAt: sql`now()`,
              updatedAt: sql`now()`,
            })
            .where(eq(conversation.id, row.id));
          // Arastirma turunda urun iskeleti gosterilmez: sonuc araştirmanin kendisidir.
          setPreview({ seq, kind: research ? "research" : "search", content: turn.message });
          return { status: "answered", source, action: "search" };
        }),
      );
    }
  } catch (error) {
    // Yalnizca sinif adi: hata mesaji kullanici metni tasiyabilir.
    console.error("[sohbet] turn failed", error instanceof Error ? error.name : "unknown");
    try {
      await releaseLease(db, input.conversationId);
    } catch {
      // Kira zaten sure dolunca duser.
    }
    return { status: "provider_error", code: "unknown" };
  } finally {
    await settleBudget();
  }
}

// ---------------------------------------------------------------------------
// Tur durumu (hafif sorgulama)
// ---------------------------------------------------------------------------

export type TurnStatus =
  | { state: "not_found" }
  /** Son mesaj kullanicinin, kira suruyor: bir tur calisiyor. */
  | { state: "in_flight" }
  /** Son mesaj kullanicinin, kira yok/dolmus: tur baslamadi ya da coktu (kurtarma). */
  | { state: "pending" }
  | { state: "answered"; preview: AssistantPreview };

interface TurnStatusRow {
  in_flight: boolean;
  role: string | null;
  kind: string | null;
  content: string | null;
  seq: number | null;
  researching: boolean;
}

/** Tek sorgu; sahiplik WHERE'de. Mesaj metni yalnizca sahibine doner. */
export async function getTurnStatus(
  db: Database,
  input: { userId: number; conversationId: string },
): Promise<TurnStatus> {
  if (!isUuid(input.conversationId)) return { state: "not_found" };
  const result = await db.execute(sql`
    SELECT (c.processing_until IS NOT NULL AND c.processing_until > now()) AS in_flight,
           m.role, m.kind, m.content, m.seq,
           EXISTS (SELECT 1 FROM research_run r
                    WHERE r.conversation_id = c.id AND r.assistant_seq = m.seq) AS researching
      FROM conversation c
      LEFT JOIN chat_message m ON m.conversation_id = c.id AND m.seq = c.message_count
     WHERE c.id = ${input.conversationId} AND c.user_id = ${input.userId}
  `);
  const row = result.rows[0] as TurnStatusRow | undefined;
  if (!row) return { state: "not_found" };
  if (row.role === "assistant" && typeof row.seq === "number") {
    return {
      state: "answered",
      preview: {
        seq: row.seq,
        kind: row.researching
          ? "research"
          : row.kind === "clarify"
            ? "clarify"
            : row.kind === "notice"
              ? "answer"
              : "search",
        content: row.content ?? "",
      },
    };
  }
  return { state: row.in_flight ? "in_flight" : "pending" };
}

// ---------------------------------------------------------------------------
// Saklama (90 gun)
// ---------------------------------------------------------------------------

export interface ConversationPurgeResult {
  deleted: number;
  truncated: boolean;
}

export async function purgeExpiredConversations(
  db: Database,
  now: Date = new Date(),
  options: { batchSize?: number; maxBatches?: number } = {},
): Promise<ConversationPurgeResult> {
  const batchSize = options.batchSize ?? 2_000;
  const maxBatches = options.maxBatches ?? 20;
  const cutoff = new Date(now.getTime() - CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  let deleted = 0;
  for (let batch = 0; batch < maxBatches; batch++) {
    const result = await db.execute(sql`
      DELETE FROM conversation
       WHERE id IN (
         SELECT id FROM conversation
          WHERE last_message_at < ${cutoff.toISOString()}::timestamptz
          ORDER BY last_message_at
          LIMIT ${batchSize}
       )
       RETURNING id
    `);
    // Karar 0323: silinen sohbetlerin canli arama gecici kayitlari (normalde TTL ile cok once gider) de temizlenir.
    await purgeLiveSessions((result.rows as { id: string }[]).map((row) => row.id));
    const count = result.rowCount ?? 0;
    deleted += count;
    if (count < batchSize) {
      await purgeExpiredTurnMetrics(db, cutoff, batchSize);
      return { deleted, truncated: false };
    }
  }
  return { deleted, truncated: true };
}

/** Karar 0244: konusmasi duran ama suresi gecen metrik satirlari (turu silinmemis olsa da) gider. */
async function purgeExpiredTurnMetrics(db: Database, cutoff: Date, batchSize: number) {
  await db.execute(sql`
    DELETE FROM chat_turn_metric
     WHERE id IN (
       SELECT id FROM chat_turn_metric
        WHERE created_at < ${cutoff.toISOString()}::timestamptz
        ORDER BY created_at
        LIMIT ${batchSize}
     )
  `);
}

/** Gunluk temizlikte digerlerinden yalitilir; hata yalnizca sinif + SQL koduyla loglanir. */
export async function purgeExpiredConversationsSafely(
  db: Database,
  now: Date = new Date(),
): Promise<ConversationPurgeResult & { failed: string | null }> {
  try {
    return { ...(await purgeExpiredConversations(db, now)), failed: null };
  } catch (error) {
    const code =
      (error as { code?: string; cause?: { code?: string } })?.cause?.code ??
      (error as { code?: string })?.code ??
      "error";
    console.warn(
      "[sohbet] retention purge failed",
      error instanceof Error ? error.name : "unknown",
      code,
    );
    return { deleted: 0, truncated: false, failed: /^[0-9A-Z]{5}$/.test(code) ? code : "error" };
  }
}

// ---------------------------------------------------------------------------
// Sonuc geri bildirimi (0055)
// ---------------------------------------------------------------------------

function isMissingTable(error: unknown): boolean {
  const code =
    (error as { cause?: { code?: string } } | null)?.cause?.code ??
    (error as { code?: string } | null)?.code;
  return code === "42P01";
}

export type ResultFeedbackStatus = "saved" | "not_found" | "invalid" | "unavailable";

/** Oy anindaki model surumu icin aranan pencere (api_usage mesaja bagli degil; yaklasik). */
const FEEDBACK_MODEL_LOOKBACK_MS = 10 * 60 * 1000;

function isMissingColumn(error: unknown): boolean {
  const code =
    (error as { cause?: { code?: string } } | null)?.cause?.code ??
    (error as { code?: string } | null)?.code;
  return code === "42703";
}

/**
 * "Bu yardimci oldu mu?" oyu (karar 0075, 0079). Sahiplik sorguda: yalnizca kullanicinin
 * kendi sohbetindeki bir ARAMA mesajina oy verilebilir. Mesaj basina tek oy, degistirilebilir;
 * ayni icerikle tekrar `updated_at`i oynatmaz. Olumsuz oy istege bagli neden/yorum tasir.
 */
export async function setResultFeedback(
  db: Database,
  input: {
    userId: number;
    conversationId: string;
    messageSeq: number;
    helpful: boolean;
    reasons?: readonly string[];
    comment?: string | null;
  },
): Promise<ResultFeedbackStatus> {
  if (!isUuid(input.conversationId)) return "not_found";
  if (!Number.isInteger(input.messageSeq) || input.messageSeq < 1) return "invalid";
  const details = validateChatFeedback(input);
  if (!details.ok) return "invalid";
  const [message] = await db
    .select({
      id: chatMessage.id,
      role: chatMessage.role,
      kind: chatMessage.kind,
      createdAt: chatMessage.createdAt,
    })
    .from(chatMessage)
    .innerJoin(conversation, eq(conversation.id, chatMessage.conversationId))
    .where(
      and(
        eq(chatMessage.conversationId, input.conversationId),
        eq(chatMessage.seq, input.messageSeq),
        eq(conversation.userId, input.userId),
      ),
    );
  if (!message) return "not_found";
  if (message.role !== "assistant" || message.kind !== "search") return "invalid";
  try {
    try {
      const [usage] = await db
        .select({ modelVersion: apiUsage.modelVersion })
        .from(apiUsage)
        .where(
          and(
            eq(apiUsage.operation, CHAT_TURN_OPERATION),
            eq(apiUsage.userId, input.userId),
            lte(apiUsage.createdAt, message.createdAt),
            gte(
              apiUsage.createdAt,
              new Date(message.createdAt.getTime() - FEEDBACK_MODEL_LOOKBACK_MS),
            ),
          ),
        )
        .orderBy(desc(apiUsage.createdAt))
        .limit(1);
      await db
        .insert(chatResultFeedback)
        .values({
          messageId: message.id,
          conversationId: input.conversationId,
          helpful: input.helpful,
          reasons: details.reasons,
          comment: details.comment,
          modelVersion: usage?.modelVersion ?? null,
        })
        .onConflictDoUpdate({
          target: chatResultFeedback.messageId,
          set: {
            helpful: input.helpful,
            reasons: details.reasons,
            comment: details.comment,
            updatedAt: sql`now()`,
          },
          // Ayni icerikle tekrar: satir degismez (idempotent).
          setWhere: sql`${chatResultFeedback.helpful} IS DISTINCT FROM ${input.helpful}
            OR ${chatResultFeedback.reasons} IS DISTINCT FROM ${sql.raw("EXCLUDED.reasons")}
            OR ${chatResultFeedback.comment} IS DISTINCT FROM ${sql.raw("EXCLUDED.comment")}`,
        });
    } catch (error) {
      // 0058 henuz uygulanmamis: yalniz evet/hayir yazilabilir. Neden/yorum varsa "saved"
      // DONME (kullanici yorumunun kaydoldugunu sanirdi): "unavailable", modal acik kalir.
      if (!isMissingColumn(error)) throw error;
      if (details.reasons.length > 0 || details.comment !== null) return "unavailable";
      // Ham SQL: Drizzle insert'i semadaki TUM kolonlari adlandirir, 0058 oncesi yine 42703 verirdi.
      await db.execute(sql`
        INSERT INTO chat_result_feedback (message_id, conversation_id, helpful)
        VALUES (${message.id}, ${input.conversationId}::uuid, ${input.helpful})
        ON CONFLICT (message_id) DO UPDATE SET helpful = EXCLUDED.helpful, updated_at = now()`);
    }
  } catch (error) {
    // Tablo yok (0055 bekliyor): oy kaydedilemedi, arayuz "kaydedemedim" der.
    if (isMissingTable(error)) return "invalid";
    throw error;
  }
  return "saved";
}
