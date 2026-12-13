/** 0147_source_product_identity.sql karsiligi (docs/decisions/0297). */
import { bigint, jsonb, pgTable, primaryKey, smallint, text, timestamp } from "drizzle-orm/pg-core";

/** Kaynak urunun kimlik katmanlari (model, konfigurasyon, varyant, GTIN, belirsizlik); birlestirmez. */
export const sourceProductIdentity = pgTable(
  "source_product_identity",
  {
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    snapshotId: bigint("snapshot_id", { mode: "number" }),
    status: text("status").notNull(),
    identityKey: text("identity_key"),
    modelCode: text("model_code"),
    modelCodeBasis: text("model_code_basis"),
    modelVersion: text("model_version"),
    family: jsonb("family").notNull().default({}),
    configuration: jsonb("configuration").notNull().default({}),
    variantAxes: jsonb("variant_axes").notNull().default({}),
    variants: jsonb("variants").notNull().default([]),
    sourceCodes: jsonb("source_codes").notNull().default({}),
    gtins: text("gtins").array().notNull().default([]),
    compatibility: jsonb("compatibility").notNull().default({}),
    uncertainties: text("uncertainties").array().notNull().default([]),
    evidence: jsonb("evidence").notNull().default({}),
    resolverVersion: smallint("resolver_version").notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    writtenAt: timestamp("written_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.source, t.externalId] })],
);
