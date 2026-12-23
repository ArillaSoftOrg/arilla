/** 0139_product_title_type.sql karsiligi (docs/decisions/0261). */
import { bigint, pgTable, real, text, timestamp } from "drizzle-orm/pg-core";

/** Cevrimdisi baslik turu denetimi; satir yoksa urun denetlenmemistir. */
export const productTitleType = pgTable("product_title_type", {
  productId: bigint("product_id", { mode: "number" }).primaryKey(),
  productType: text("product_type").notNull(),
  productRole: text("product_role").notNull(),
  typeConfidence: real("type_confidence").notNull(),
  modelVersion: text("model_version").notNull(),
  titleHash: text("title_hash").notNull(),
  classifiedAt: timestamp("classified_at", { withTimezone: true }).notNull().defaultNow(),
});
