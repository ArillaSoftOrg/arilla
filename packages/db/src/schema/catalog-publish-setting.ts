/** 0126_catalog_publish_setting.sql karsiligi (docs/decisions/0231). */
import { bigint, integer, pgTable, timestamp } from "drizzle-orm/pg-core";

/**
 * Magaza basina katalog yayin kotasi: `catalog_build auto` kosu basina en fazla bu kadar urunu
 * yayinlar. Satir yoksa komut satiri (`--publish-limit`) gecerlidir. Sinirlar CHECK ile zorunlu
 * (`packages/core/src/catalog/publish-settings.ts` ile ayni).
 */
export const catalogPublishSetting = pgTable("catalog_publish_setting", {
  merchantId: bigint("merchant_id", { mode: "number" }).primaryKey(),
  publishLimit: integer("publish_limit").notNull(),
  /** Son degistiren yonetici; hesap silinirse NULL (SET NULL). */
  updatedBy: bigint("updated_by", { mode: "number" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
