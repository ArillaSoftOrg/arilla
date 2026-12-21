/** 0007_attribution.sql karsiligi. */
import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/** Merchant'a giden her cikis buradan gecer. Attribution kaydi olmadan link yok. */
export const click = pgTable("click", {
  /** click_id — deeplink icinde tasinir. */
  id: uuid("id").primaryKey().defaultRandom(),
  userId: bigint("user_id", { mode: "number" }),
  sessionId: text("session_id").notNull(),
  creatorId: bigint("creator_id", { mode: "number" }),
  offerId: bigint("offer_id", { mode: "number" }).notNull(),
  productId: bigint("product_id", { mode: "number" }),
  channel: text("channel").$type<"web" | "mcp" | "extension" | "api" | "prefix_link">().notNull(),
  surface: text("surface"),
  priceAtClick: bigint("price_at_click", { mode: "number" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  sourceSimilarityKind: text("source_similarity_kind").$type<
    "same" | "visual" | "semantic" | "substitute"
  >(),
  resultPosition: smallint("result_position"),
});

/**
 * Karar 0322: harici (katalog dışı) canlı alışveriş teklifleri için çıkış kaydı. `click` ve `offer` DEĞİŞMEZ; sahte
 * `offer_id` yoktur. Tam URL, başlık, arama metni, sağlayıcı belirteci ve ham ürün verisi SAKLANMAZ.
 */
export const externalClick = pgTable("external_click", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: bigint("user_id", { mode: "number" }),
  sessionId: text("session_id").notNull(),
  provider: text("provider")
    .$type<"serpapi_google_shopping" | "searchapi_google_shopping">()
    .notNull(),
  liveRef: text("live_ref").notNull(),
  linkKind: text("link_kind").$type<"listed_store" | "alternative_store">().notNull(),
  sellerHost: text("seller_host").notNull(),
  priceAtClick: bigint("price_at_click", { mode: "number" }),
  surface: text("surface").$type<"chat_live">().notNull().default("chat_live"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const conversion = pgTable("conversion", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  clickId: uuid("click_id"),
  merchantId: bigint("merchant_id", { mode: "number" }).notNull(),
  creatorId: bigint("creator_id", { mode: "number" }),
  externalOrderId: text("external_order_id"),
  orderValue: bigint("order_value", { mode: "number" }).notNull(),
  commission: bigint("commission", { mode: "number" }),
  status: text("status")
    .$type<"pending" | "confirmed" | "cancelled" | "paid">()
    .notNull()
    .default("pending"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  reconciledAt: timestamp("reconciled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Her model cagrisi buraya yazilir. Maliyet olculemiyorsa kontrol edilemez. */
export const apiUsage = pgTable("api_usage", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  sessionId: text("session_id"),
  userId: bigint("user_id", { mode: "number" }),
  b2bClientId: bigint("b2b_client_id", { mode: "number" }),
  operation: text("operation").notNull(),
  modelVersion: text("model_version"),
  units: integer("units").notNull().default(1),
  /** TRY milyonda bir. */
  costMicros: bigint("cost_micros", { mode: "number" }).notNull().default(0),
  cacheHit: boolean("cache_hit").notNull().default(false),
  /** 0134 (karar 0244): HTTP denemesinin suresi (ms); eski satirlarda NULL. */
  latencyMs: integer("latency_ms"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Her kosu buraya yazilir. Sessiz basarisizlik kabul edilmez. */
export const ingestRun = pgTable("ingest_run", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  merchantId: bigint("merchant_id", { mode: "number" }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  status: text("status")
    .$type<"running" | "success" | "partial" | "failed">()
    .notNull()
    .default("running"),
  offersSeen: integer("offers_seen").notNull().default(0),
  offersCreated: integer("offers_created").notNull().default(0),
  offersUpdated: integer("offers_updated").notNull().default(0),
  pricePointsWritten: integer("price_points_written").notNull().default(0),
  errorText: text("error_text"),
  /** 0065 (karar 0111): besleme kosusu baglami, sayaclar, yeniden deneme, kontrol noktasi. */
  feedSourceId: bigint("feed_source_id", { mode: "number" }),
  snapshotId: bigint("snapshot_id", { mode: "number" }),
  offersUnchanged: integer("offers_unchanged").notNull().default(0),
  offersDeactivated: integer("offers_deactivated").notNull().default(0),
  recordsRejected: integer("records_rejected").notNull().default(0),
  attempt: smallint("attempt").notNull().default(1),
  nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
  checkpoint: jsonb("checkpoint").$type<Record<string, unknown>>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
});
