/** 0144/0145_product_attribute*.sql karsiligi (docs/decisions/0293). */
import {
  bigint,
  boolean,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/** Kaynaktan bagimsiz kanonik ozellik sozlugu (aynasi: services/ingest/attributes/data). */
export const attributeDefinition = pgTable("attribute_definition", {
  key: text("key").primaryKey(),
  labelTr: text("label_tr").notNull(),
  valueType: text("value_type").notNull(),
  unit: text("unit"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Urun basina (kanonik anahtar, kaynak) icin tek normalize deger + kaynaga yakin iz. */
export const productAttribute = pgTable(
  "product_attribute",
  {
    productId: bigint("product_id", { mode: "number" }).notNull(),
    attributeKey: text("attribute_key").notNull(),
    source: text("source").notNull(),
    sourceKeyId: bigint("source_key_id", { mode: "number" }).notNull(),
    sourceKeyName: text("source_key_name").notNull(),
    sourceValue: text("source_value").notNull(),
    valueText: text("value_text"),
    valueNumber: numeric("value_number", { precision: 18, scale: 6 }),
    valueNumberMax: numeric("value_number_max", { precision: 18, scale: 6 }),
    bound: text("bound"),
    unit: text("unit"),
    valueBool: boolean("value_bool"),
    valueTokens: text("value_tokens").array(),
    /** exact | range | alternatives | min | max | text | boolean | list (0145). */
    valueKind: text("value_kind"),
    /** "50 Hz / 60 Hz": AYRI alternatifler (sirali); araliktaki degerler gecerli degildir. */
    valueAlternatives: numeric("value_alternatives", { precision: 18, scale: 6 }).array(),
    mapVersion: smallint("map_version").notNull(),
    normalizerVersion: smallint("normalizer_version").notNull(),
    snapshotId: bigint("snapshot_id", { mode: "number" }),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    writtenAt: timestamp("written_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.attributeKey, t.source] })],
);
