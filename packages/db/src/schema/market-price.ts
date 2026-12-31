/** 0171_market_price.sql: written only by `services/ingest/market` (decision 0385). */
import {
  bigint,
  boolean,
  date,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const marketProduct = pgTable("market_product", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  source: text("source").$type<"cimri">().notNull(),
  externalId: text("external_id").notNull(),
  url: text("url").notNull(),
  name: text("name").notNull(),
  brand: text("brand"),
  category: text("category"),
  gtin: text("gtin"),
  imageUrls: jsonb("image_urls").$type<string[]>().notNull(),
  attributes: jsonb("attributes").$type<{ name: string; value: string }[]>().notNull(),
  productId: bigint("product_id", { mode: "number" }),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
});

export const marketOffer = pgTable(
  "market_offer",
  {
    marketProductId: bigint("market_product_id", { mode: "number" }).notNull(),
    url: text("url").notNull(),
    merchantName: text("merchant_name").notNull(),
    sellerName: text("seller_name"),
    price: bigint("price", { mode: "number" }).notNull(),
    inStock: boolean("in_stock"),
    itemCondition: text("item_condition"),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.marketProductId, t.url, t.observedAt] })],
);

export const marketPriceDay = pgTable(
  "market_price_day",
  {
    marketProductId: bigint("market_product_id", { mode: "number" }).notNull(),
    day: date("day").notNull(),
    price: bigint("price", { mode: "number" }).notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.marketProductId, t.day] })],
);
