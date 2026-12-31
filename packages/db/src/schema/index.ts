/**
 * Semanin TypeScript karsiligi. Dosya basina bir migration:
 * catalog↔0002, price↔0003, semantic↔0004, auth↔0005, creator↔0006,
 * attribution↔0007, search↔0008, discovery↔0009, user-intake↔0013,
 * admin↔0027, entitlement↔0034, marketing↔0035, activity↔0036,
 * search↔0040 (`search_query_day`), ops↔0041 (`job_run`),
 * search↔0044 (`query_interpretation`), email-setting↔0120, search-rules↔0122, catalog-publish-setting↔0126, category-facet-profile↔0129, search-head-pool↔0130, title-type↔0139, product-attribute↔0144, brand-identity↔0146, source-product-identity↔0147, source-product-description↔0148, trend-terms↔0149.
 * feedback↔0032, forms↔0043, chat↔0054 (+0055 `chat_result_feedback`, +0057 `chat_attachment`,
 * +0128 `chat_turn`, `chat_turn_event`, `chat_turn_result`, +0134 `chat_turn_metric`, +0138 `conversation_share`),
 * trends↔0056 (`trend`, `trend_product`), ai-eval↔0060, data-intelligence↔0064,
 * external-category↔0096 (+0097 tohum verisi), tracking↔0080, collection↔0070, pricing↔0067, feed↔0065, 0066 (yeni tablolar; 0065'in `seller`/`canonical_variant` ve offer/offer_variant
 * kolonlari catalog.ts'de, `ingest_run` kolonlari attribution.ts'dedir).
 * 0036'nin `session` kolonlari auth.ts'de, 0037'nin `user_consent`
 * kolonlari discovery.ts'dedir.
 *
 * Bir migration degistiginde ayni adli dosya guncellenir. Uyumu
 * `pnpm db:verify` calistirarak kanitlar — elle yazilan semanin tek riski
 * sessiz kaymadir ve o betik onu yakalar.
 */

export * from "./activity.ts";
export * from "./admin.ts";
export * from "./ai-eval.ts";
export * from "./attribution.ts";
export * from "./auth.ts";
export * from "./brand-identity.ts";
export * from "./catalog.ts";
export * from "./catalog-publish-setting.ts";
export * from "./category-facet-profile.ts";
export * from "./chat.ts";
export * from "./collection.ts";
export * from "./creator.ts";
export * from "./data-intelligence.ts";
export * from "./discovery.ts";
export * from "./email-setting.ts";
export * from "./entitlement.ts";
export * from "./external-category.ts";
export * from "./feed.ts";
export * from "./feedback.ts";
export * from "./forms.ts";
export * from "./league.ts";
export * from "./market-price.ts";
export * from "./marketing.ts";
export * from "./ops.ts";
export * from "./price.ts";
export * from "./price-drop.ts";
export * from "./pricing.ts";
export * from "./product-attribute.ts";
export * from "./search.ts";
export * from "./search-head-pool.ts";
export * from "./search-rules.ts";
export * from "./semantic.ts";
export * from "./source-product-description.ts";
export * from "./source-product-identity.ts";
export * from "./title-type.ts";
export * from "./tracking.ts";
export * from "./trend-terms.ts";
export * from "./trends.ts";
export * from "./user-intake.ts";
