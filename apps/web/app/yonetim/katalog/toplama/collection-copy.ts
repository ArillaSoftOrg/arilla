/**
 * Toplama merkezi metinleri (karar 0230): iki sayfadaki kopyaların yerine tek kaynak.
 * Kullanıcıya görünen metin; tümü büyük harf kullanılmaz.
 */
import type { CollectionMethod } from "@arilla/core";
import { formatCount } from "../../format.ts";

/** Kota engel nedenleri (`getCollectionStatus` → `quota.blockedBy`). */
export const BLOCKED_TEXT: Readonly<Record<string, string>> = {
  disabled: "Kaynak kapalı (collection_source.enabled = false).",
  open_run: "Açık bir toplama koşusu var; sürdürülebilir.",
  interval: "Kaynak politikasındaki en az aralık dolmadı.",
  week: "Son 7 günün koşu hakkı doldu.",
  month: "Bu takvim ayının koşu hakkı doldu.",
  daily_requests: "Bugünkü HTTP isteği hakkı doldu; UTC gün dönümünde yenilenir.",
  monthly_requests: "Bu ayın HTTP isteği hakkı doldu; UTC ay başında yenilenir.",
  monthly_products: "Bu ayın ürün hakkı doldu; UTC ay başında yenilenir.",
};

/** Zamanlanmış toplama engel nedenleri (`scheduleVerdict` → `blockedBy`). */
export const SCHEDULE_TEXT: Readonly<Record<string, string>> = {
  flag_off: "Kapalı (CATALOG_AUTO_COLLECT_ENABLED).",
  no_template: "Etkin şablon ya da kapanmış koşu yok; şablon ekleyin ya da ilk koşuyu elle yapın.",
  interval: "Kaynak politikasındaki en az aralık dolmadı.",
  week: "Son 7 günün koşu hakkı doldu.",
  month: "Bu takvim ayının koşu hakkı doldu.",
  open_run: "Açık koşu var; elle tamamlanmalı ya da iptal edilmeli.",
  quota: "Kaynak kotası yeni koşuya izin vermiyor.",
};

/** Genel bakış satırında okunamayan kaynak nedeni (`getCollectionOverview` → `error`). */
export const OVERVIEW_ERROR_TEXT: Readonly<Record<string, string>> = {
  server_connector: "Sunucu bağlayıcısı; bu sayfanın zamanlayıcısına girmez.",
  unknown_source: "Kaynak tanımlı değil ya da bayrağı kapalı.",
  collection_source_unknown: "Kaynak politikası (collection_source) yok.",
};

export const METHOD_TEXT: Readonly<Record<CollectionMethod, string>> = {
  browser_fetch: "Yönetici tarayıcısı (doğrudan okuma)",
  browser_extension: "Yönetici tarayıcısı (eklenti)",
  server_api: "Sunucu (resmi API)",
  server_feed: "Sunucu (ürün dosyası)",
};

export function limitText(used: number, limit: number | null): string {
  return limit === null
    ? `${formatCount(used)} / sınırsız`
    : `${formatCount(used)} / ${formatCount(limit)}`;
}
