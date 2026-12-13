/** 0146_brand_identity.sql karsiligi (docs/decisions/0296). */
import { bigint, jsonb, pgTable, primaryKey, smallint, text, timestamp } from "drizzle-orm/pg-core";

/** Insan onayli marka takma adi; `source` NULL = her magaza. */
export const brandAlias = pgTable("brand_alias", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  brandId: bigint("brand_id", { mode: "number" }).notNull(),
  aliasKey: text("alias_key").notNull(),
  aliasRaw: text("alias_raw").notNull(),
  kind: text("kind").notNull(),
  source: text("source"),
  status: text("status").notNull().default("proposed"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Magaza marka kimligi -> kanonik marka (durum, dayanak, kanit, cozumleyici surumu). */
export const sourceBrand = pgTable(
  "source_brand",
  {
    source: text("source").notNull(),
    sourceBrandId: bigint("source_brand_id", { mode: "number" }).notNull(),
    webBrandId: bigint("web_brand_id", { mode: "number" }),
    nameRaw: text("name_raw").notNull(),
    nameKey: text("name_key").notNull(),
    brandId: bigint("brand_id", { mode: "number" }),
    status: text("status").notNull(),
    basis: text("basis").notNull(),
    evidence: jsonb("evidence").notNull().default({}),
    resolverVersion: smallint("resolver_version").notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    writtenAt: timestamp("written_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.source, t.sourceBrandId] })],
);
