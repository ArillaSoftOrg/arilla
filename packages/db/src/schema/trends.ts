/** 0056_trend_collections.sql karsiligi (docs/decisions/0077). */
import {
  bigint,
  boolean,
  integer,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export type TrendCategory = "moda" | "guzellik" | "ev-yasam" | "ogrenci" | "genel";
export type TrendCoverSourceKind =
  | "original"
  | "licensed"
  | "creator_supplied"
  | "ai_generated"
  | "legacy_url";
export type TrendStatus = "draft" | "published" | "archived";
export type TrendType = "evergreen" | "seasonal" | "campaign";
/** Urun baglarinin sahibi (0100, docs/decisions/0147): `manual` trende curate dokunmaz. */
export type TrendCuration = "auto" | "manual";

/**
 * Editoryal urun kesfi koleksiyonu. Blog degil: baslik, tek cumle aciklama ve
 * urun izgarasi. `trend_snapshot` (donemlik/algoritmik) ile karistirilmaz.
 */
export const trend = pgTable("trend", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  category: text("category").$type<TrendCategory>().notNull(),
  /** Ayri editoryal gorsel yoksa NULL; okuma temsilci urun gorseline duser. */
  heroImageUrl: text("hero_image_url"),
  /** 0156 (karar 0318): yüklenen master'ın R2 anahtarı; NULL = dış URL ya da kapak yok. */
  heroMediaKey: text("hero_media_key"),
  /** Master'ın gerçek piksel genişliği; anahtarla birlikte dolu/boş. srcset bildirimleri bundan türer. */
  heroMediaWidth: integer("hero_media_width"),
  /** Odak noktası 0-1 (görselin sol-üstünden); ikisi birlikte dolu ya da boş. NULL = merkez. */
  heroFocalX: real("hero_focal_x"),
  heroFocalY: real("hero_focal_y"),
  heroSourceKind: text("hero_source_kind").$type<TrendCoverSourceKind>(),
  heroSourceNote: text("hero_source_note"),
  heroLicenseRef: text("hero_license_ref"),
  heroAiProvider: text("hero_ai_provider"),
  heroAiModel: text("hero_ai_model"),
  status: text("status").$type<TrendStatus>().notNull().default("draft"),
  featured: boolean("featured").notNull().default(false),
  trendType: text("trend_type").$type<TrendType>().notNull().default("evergreen"),
  sortOrder: integer("sort_order").notNull().default(0),
  curation: text("curation").$type<TrendCuration>().notNull().default("auto"),
  activeFrom: timestamp("active_from", { withTimezone: true }),
  activeUntil: timestamp("active_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Trend-urun bagi; `sort_order` trend icindeki sira (0 = en iyi eslesme). */
export const trendProduct = pgTable(
  "trend_product",
  {
    trendId: bigint("trend_id", { mode: "number" }).notNull(),
    productId: bigint("product_id", { mode: "number" }).notNull(),
    sortOrder: integer("sort_order").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.trendId, table.productId] })],
);
