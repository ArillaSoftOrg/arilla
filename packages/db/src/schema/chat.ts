/** 0054_conversation.sql karsiligi (docs/decisions/0074). */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  customType,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/** Postgres BYTEA <-> Node Buffer. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export type ChatMessageRole = "user" | "assistant";
export type ChatMessageKind = "text" | "option" | "skip" | "clarify" | "search" | "notice";

/** Kullanicinin kendi sohbeti. Sahiplik her sorguda `user_id` ile denetlenir. */
export const conversation = pgTable("conversation", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  /** Normalize edilmis, birlestirilmis `SearchIntent`; sekli core'da dogrulanir. */
  currentSearchIntent: jsonb("current_search_intent").$type<Record<string, unknown>>(),
  /** Acik netlestirme sorusu; core'daki `ClarifyQuestion` sekli. */
  pendingQuestion: jsonb("pending_question").$type<Record<string, unknown>>(),
  title: text("title").notNull(),
  /** Model cagrisi suresince bir turu sahiplenen kira. */
  processingUntil: timestamp("processing_until", { withTimezone: true }),
  messageCount: integer("message_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Eklenir, degistirilmez (arilla_app'ten UPDATE geri alindi). */
export const chatMessage = pgTable("chat_message", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  conversationId: uuid("conversation_id").notNull(),
  seq: integer("seq").notNull(),
  role: text("role").$type<ChatMessageRole>().notNull(),
  kind: text("kind").$type<ChatMessageKind>().notNull(),
  content: text("content").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>(),
  clientRequestId: text("client_request_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 0055: bir arama mesajinin sonuc blogu icin tek evet/hayir oyu. Metin tasimaz. */
export const chatResultFeedback = pgTable("chat_result_feedback", {
  messageId: bigint("message_id", { mode: "number" }).primaryKey(),
  conversationId: uuid("conversation_id").notNull(),
  helpful: boolean("helpful").notNull(),
  /** 0058 (karar 0079): izinli neden kodlari; yalniz olumsuz oyda dolu. */
  reasons: text("reasons").array().notNull().default(sql`'{}'`),
  /** 0058: istege bagli serbest metin (<=500); 90 gun sonra NULL'lanir. */
  comment: text("comment"),
  /** 0058: oy anindaki yaklasik model surumu (api_usage'dan, FK yok). */
  modelVersion: text("model_version"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 0116 (karar 0202): degerlendirme metni icin AYRI oy; `chat_result_feedback` degismez.
 * Mesaj basina tek satir; neden kodlari `inaccurate | unclear | irrelevant | other`.
 */
export const chatExplanationFeedback = pgTable("chat_explanation_feedback", {
  messageId: bigint("message_id", { mode: "number" }).primaryKey(),
  conversationId: uuid("conversation_id").notNull(),
  helpful: boolean("helpful").notNull(),
  reasons: text("reasons").array().notNull().default(sql`'{}'`),
  comment: text("comment"),
  modelVersion: text("model_version"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 0057 (karar 0078): ilk mesaja eklenen on islenmis urun fotografi. Mesaj
 * `payload.attachmentId` ile baglanir. Sohbetle birlikte silinir; yalnizca sahibine sunulur.
 */
export const chatAttachment = pgTable("chat_attachment", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  mimeType: text("mime_type").$type<"image/jpeg" | "image/png">().notNull(),
  data: bytea("data").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  sha256: text("sha256").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ChatTurnState =
  | "received"
  | "routed"
  | "interpreting"
  | "searching"
  | "results_ready"
  | "composing"
  | "done"
  | "failed"
  | "cancelled"
  | "superseded";

export type ChatTurnRoute =
  | "structured_action"
  | "clarify_answer"
  | "view_change"
  | "product_question"
  | "free_text"
  | "link";

export type ChatTurnOutcome =
  | "ok"
  | "partial"
  | "no_results"
  | "timeout"
  | "failed"
  | "clarify"
  | "answered"
  | "cancelled"
  | "superseded";

/**
 * 0128 (karar 0233): kullanici mesaji basina tur. Her yazim `lease_epoch` kosulludur (fencing);
 * `intent` checkpoint'tir. Mesaj metni tasimaz.
 */
export const chatTurn = pgTable("chat_turn", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull(),
  userMessageSeq: integer("user_message_seq").notNull(),
  state: text("state").$type<ChatTurnState>().notNull().default("received"),
  route: text("route").$type<ChatTurnRoute>(),
  leaseOwner: text("lease_owner"),
  leaseEpoch: bigint("lease_epoch", { mode: "number" }).notNull().default(0),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  attempt: smallint("attempt").notNull().default(0),
  modelCalls: smallint("model_calls").notNull().default(0),
  cancelRequestedAt: timestamp("cancel_requested_at", { withTimezone: true }),
  intent: jsonb("intent").$type<Record<string, unknown>>(),
  intentUsageId: bigint("intent_usage_id", { mode: "number" }),
  lastEventSeq: integer("last_event_seq").notNull().default(0),
  outcome: text("outcome").$type<ChatTurnOutcome>(),
  assistantMessageSeq: integer("assistant_message_seq"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export type ChatTurnEventKind =
  | "stage"
  | "clarify"
  | "results"
  | "block"
  | "actions"
  | "partial_error"
  | "done";

/** 0128: append-only tur olay gunlugu (bildirim; dogruluk kaynagi degil). */
export const chatTurnEvent = pgTable(
  "chat_turn_event",
  {
    turnId: uuid("turn_id").notNull(),
    eventSeq: integer("event_seq").notNull(),
    kind: text("kind").$type<ChatTurnEventKind>().notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.turnId, t.eventSeq] })],
);

export type ChatTurnResultState = "computing" | "ready" | "failed";

/** 0128: `(turn_id, view_key)` basina sonuc snapshot'i; aramadan once `computing` ile talep edilir. */
export const chatTurnResult = pgTable(
  "chat_turn_result",
  {
    turnId: uuid("turn_id").notNull(),
    viewKey: text("view_key").notNull(),
    state: text("state").$type<ChatTurnResultState>().notNull().default("computing"),
    computedByEpoch: bigint("computed_by_epoch", { mode: "number" }).notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
    versions: jsonb("versions").$type<Record<string, unknown>>().notNull().default({}),
    items: jsonb("items").$type<unknown[]>(),
    total: integer("total"),
    totalKind: text("total_kind").$type<"exact" | "at_least" | "truncated">(),
    storeCount: integer("store_count"),
    outcome: text("outcome").$type<"ok" | "partial" | "no_results" | "timeout" | "failed">(),
    priceObservedAt: timestamp("price_observed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.turnId, t.viewKey] })],
);

export type ChatTurnMetricKind = "turn" | "action" | "view";

/** 0134 (karar 0244): tur basina asama sureleri ve model cagrisi; yalniz sayi. */
export const chatTurnMetric = pgTable("chat_turn_metric", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  kind: text("kind").$type<ChatTurnMetricKind>().notNull(),
  turnId: uuid("turn_id"),
  route: text("route"),
  outcome: text("outcome"),
  stageMs: jsonb("stage_ms").$type<Record<string, number>>().notNull().default({}),
  modelCalls: smallint("model_calls").notNull().default(0),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 0138 (karar 0256): sohbetin salt okunur, herkese acik paylasim baglantisi. `token` yetkidir;
 * sohbet ya da kullanici silinince CASCADE ile gider. Bir sohbet icin tek aktif satir.
 */
export const conversationShare = pgTable("conversation_share", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  token: text("token").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  /** 0141 (karar 0283): paylasilan son mesajin `seq` degeri; sonradan eklenenler acik onay olmadan gorunmez. */
  upToSeq: integer("up_to_seq"),
});
