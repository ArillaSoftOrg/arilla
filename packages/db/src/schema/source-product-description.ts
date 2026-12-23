/** 0148_source_product_description.sql karsiligi (docs/decisions/0301). */
import {
  bigint,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/** Ham aciklamadan TUREYEN normalize gorunum (ham metin snapshot'ta kalir; dogrulanmis bilgi degil). */
export const sourceProductDescription = pgTable(
  "source_product_description",
  {
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    snapshotId: bigint("snapshot_id", { mode: "number" }),
    status: text("status").notNull(),
    rawHash: text("raw_hash"),
    rawChars: integer("raw_chars").notNull(),
    language: text("language").notNull(),
    normalizedText: text("normalized_text").notNull(),
    blocks: jsonb("blocks").notNull().default([]),
    removed: jsonb("removed").notNull().default([]),
    facts: jsonb("facts").notNull().default({}),
    metrics: jsonb("metrics").notNull().default({}),
    coverage: jsonb("coverage").notNull().default({}),
    flags: text("flags").array().notNull().default([]),
    consistency: jsonb("consistency").notNull().default({}),
    verification: text("verification").notNull().default("unverified"),
    normalizerVersion: smallint("normalizer_version").notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    writtenAt: timestamp("written_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.source, t.externalId] })],
);
