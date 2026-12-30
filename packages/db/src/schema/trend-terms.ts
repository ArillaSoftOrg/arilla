/** 0149_trend_terms.sql karsiligi (docs/decisions/0317). */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  foreignKey,
  index,
  integer,
  pgTable,
  pgView,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { trend } from "./trends.ts";

export type TrendTermKind = "category" | "theme";
/** Kategori icin primary | secondary; tema icin member (CHECK ile zorlanir). */
export type TrendTermLinkRole = "primary" | "secondary" | "member";
/** 'migration' = geri doldurma, 'legacy_sync' = eski yazma yansimasi, 'editor' = yonetim paneli. */
export type TrendTermLinkSource = "editor" | "migration" | "legacy_sync";
/** `trend_classification.category_state`: ana yok + ikincil var ile tamamen kategorisiz ayridir. */
export type TrendCategoryState = "primary" | "secondary_only" | "uncategorized";

/**
 * Kategori/tema terimi. Silinmez, gizlenir; `slug` ve `kind` degismez (uygulama rolunun yalniz
 * `label`, `sort_order`, `is_visible`, `updated_at` UPDATE yetkisi vardir).
 */
export const trendTerm = pgTable(
  "trend_term",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    kind: text("kind").$type<TrendTermKind>().notNull(),
    slug: text("slug").notNull().unique(),
    label: text("label").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isVisible: boolean("is_visible").notNull().default(true),
    /** Tekilleştirme önceliği (0152): küçük sayı = yüksek öncelik; sort_order sayfa sırasıdır. */
    dedupeRank: integer("dedupe_rank").notNull().default(100),
    /** Tema açıklaması (0154): NULL = yok; 1–200 karakter, kırpılmış. Yalnız temalarda kullanılır. */
    description: text("description"),
    /** Tematik vitrin (0160, karar 0359): yalnız temalarda; varsayılan taslak. */
    showcasePublished: boolean("showcase_published").notNull().default(false),
    showcaseFrom: timestamp("showcase_from", { withTimezone: true }),
    showcaseUntil: timestamp("showcase_until", { withTimezone: true }),
    showcaseArchivedAt: timestamp("showcase_archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("trend_term_order_idx").on(table.kind, table.sortOrder, table.id)],
);

/** Koleksiyon-terim iliskisi. En cok bir `primary` (kismi UNIQUE indeks); kind terimle tutarli. */
export const trendTermLink = pgTable(
  "trend_term_link",
  {
    trendId: bigint("trend_id", { mode: "number" })
      .notNull()
      .references(() => trend.id, { onDelete: "cascade" }),
    termId: bigint("term_id", { mode: "number" }).notNull(),
    kind: text("kind").$type<TrendTermKind>().notNull(),
    role: text("role").$type<TrendTermLinkRole>().notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    source: text("source").$type<TrendTermLinkSource>().notNull().default("editor"),
    /** Vitrin içi sıra (0160); NULL = genel koleksiyon sırası. */
    showcasePosition: integer("showcase_position"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.trendId, table.termId] }),
    foreignKey({
      name: "trend_term_link_term_fk",
      columns: [table.termId, table.kind],
      foreignColumns: [trendTerm.id, trendTerm.kind],
    }).onDelete("restrict"),
    uniqueIndex("trend_term_link_one_primary_idx")
      .on(table.trendId)
      .where(sql`${table.role} = 'primary'`),
    index("trend_term_link_term_idx").on(table.termId, table.trendId),
  ],
);

/** Editorun devrettigi koleksiyonlar (kalici); geri doldurma/senkronizasyon bunlara dokunmaz. */
export const trendTermOwnership = pgTable("trend_term_ownership", {
  trendId: bigint("trend_id", { mode: "number" })
    .primaryKey()
    .references(() => trend.id, { onDelete: "cascade" }),
  ownedAt: timestamp("owned_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Salt okunur turetilmis gorunum; migration'daki tanimdir (`existing`). */
export const trendClassification = pgView("trend_classification", {
  trendId: bigint("trend_id", { mode: "number" }).notNull(),
  categoryState: text("category_state").$type<TrendCategoryState>().notNull(),
  secondaryCount: integer("secondary_count").notNull(),
  themeCount: integer("theme_count").notNull(),
  editorOwned: boolean("editor_owned").notNull(),
}).existing();

/** Öne çıkarılan vitrin sayısı (0160, tek satır). */
export const trendShowcaseSetting = pgTable("trend_showcase_setting", {
  id: boolean("id").primaryKey().default(true),
  maxVisible: integer("max_visible").notNull().default(3),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
