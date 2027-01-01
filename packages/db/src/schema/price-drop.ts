/** 0166_price_drop.sql: derived table, written only by `services/ingest/deals` (decision 0379). */
import { bigint, char, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const priceDrop = pgTable("price_drop", {
  offerId: bigint("offer_id", { mode: "number" }).primaryKey(),
  productId: bigint("product_id", { mode: "number" }).notNull(),
  merchantId: bigint("merchant_id", { mode: "number" }).notNull(),
  brandId: bigint("brand_id", { mode: "number" }),
  categoryKey: text("category_key").notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  currentPrice: bigint("current_price", { mode: "number" }).notNull(),
  referencePrice: bigint("reference_price", { mode: "number" }).notNull(),
  savings: bigint("savings", { mode: "number" }).notNull(),
  dropBp: integer("drop_bp").notNull(),
  method: text("method").$type<"previous" | "median" | "market">().notNull(),
  droppedAt: timestamp("dropped_at", { withTimezone: true }).notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull(),
  spark: jsonb("spark").$type<[string, number][]>().notNull(),
  computedAt: timestamp("computed_at", { withTimezone: true }).notNull(),
});
