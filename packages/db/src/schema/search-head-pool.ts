/** 0130 karsiligi (karar 0236): bas isim aday havuzu; gece isi yazar, istek yolu yalniz okur. */
import {
  bigint,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const searchHeadPoolKey = pgTable("search_head_pool_key", {
  keyHash: text("key_hash").primaryKey(),
  term: text("term").notNull(),
  condition: text("condition").notNull(),
  sizeTry: integer("size_try").notNull().default(0),
  sizeForeign: integer("size_foreign").notNull().default(0),
  builtAt: timestamp("built_at", { withTimezone: true }).notNull().defaultNow(),
});

export const searchHeadPool = pgTable(
  "search_head_pool",
  {
    keyHash: text("key_hash").notNull(),
    part: smallint("part").notNull(),
    rank: integer("rank").notNull(),
    productId: bigint("product_id", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.keyHash, t.part, t.rank] })],
);
