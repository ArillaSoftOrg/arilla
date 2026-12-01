/** 0129 karsiligi (sohbet asistani plani F2): kategori facet profili; gece isi yazar, istek okur. */
import { bigint, integer, jsonb, pgTable, real, smallint, timestamp } from "drizzle-orm/pg-core";

export interface FacetBrandShare {
  brand: string;
  share: number;
}

export interface FacetAttributeProfile {
  fill: number;
  values: { value: string; share: number }[];
}

export const categoryFacetProfile = pgTable("category_facet_profile", {
  categoryId: bigint("category_id", { mode: "number" }).primaryKey(),
  profileVersion: smallint("profile_version").notNull(),
  productCount: integer("product_count").notNull(),
  sampleSize: integer("sample_size").notNull(),
  pricedShare: real("priced_share").notNull(),
  priceP10: bigint("price_p10", { mode: "number" }),
  priceP25: bigint("price_p25", { mode: "number" }),
  priceP50: bigint("price_p50", { mode: "number" }),
  priceP75: bigint("price_p75", { mode: "number" }),
  priceP90: bigint("price_p90", { mode: "number" }),
  topBrands: jsonb("top_brands").$type<FacetBrandShare[]>().notNull().default([]),
  brandFill: real("brand_fill").notNull().default(0),
  colorFill: real("color_fill").notNull().default(0),
  attributes: jsonb("attributes")
    .$type<Record<string, FacetAttributeProfile>>()
    .notNull()
    .default({}),
  computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
});
