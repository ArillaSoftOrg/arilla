/**
 * Katalog yayın kotası (docs/decisions/0231). `catalog_build auto` her koşuda bir mağaza için en
 * fazla `publish_limit` ürünü yayına alır. Kota `catalog_publish_setting` tablosundadır (mağaza
 * başına bir satır); satır yoksa gece işi komut satırındaki değeri kullanır.
 *
 * Okuma ve yazma `catalog.write` ister. Yazma: yetki (ikinci kez), katı doğrulama, aynı işlemde
 * denetim kaydı. Değişiklik bir sonraki koşuda geçerli olur; çalışan koşuyu etkilemez.
 */
import { catalogPublishSetting, type Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { recordAdminEvent } from "../admin/audit.ts";
import { type AdminActor, assertCapability } from "../admin/capabilities.ts";

/** Sınırlar migration CHECK'i ve `catalog_build.auto` ile AYNIDIR (testler denetler). */
export const CATALOG_PUBLISH_LIMIT_MIN = 1_000;
export const CATALOG_PUBLISH_LIMIT_MAX = 5_000_000;

export class CatalogPublishSettingsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalogPublishSettingsValidationError";
  }
}

const formatTr = (n: number): string => n.toLocaleString("tr-TR");

/**
 * Formdan gelen kota. Tamsayı ya da rakam dizgisi kabul edilir; binlik ayırıcı olarak nokta,
 * boşluk ve alt çizgi yok sayılır ("1.000.000"). Ondalık, eksi ve sınır dışı değer reddedilir.
 */
export function parseCatalogPublishLimit(input: unknown): number {
  let value: number;
  if (typeof input === "number") {
    value = input;
  } else if (typeof input === "string") {
    const digits = input.trim().replace(/[.\s_]/g, "");
    if (!/^[0-9]{1,9}$/.test(digits)) {
      throw new CatalogPublishSettingsValidationError("Kota yalnızca rakamlardan oluşmalı.");
    }
    value = Number(digits);
  } else {
    throw new CatalogPublishSettingsValidationError("Kota bir sayı olmalı.");
  }
  if (!Number.isSafeInteger(value)) {
    throw new CatalogPublishSettingsValidationError("Kota tam sayı olmalı.");
  }
  if (value < CATALOG_PUBLISH_LIMIT_MIN || value > CATALOG_PUBLISH_LIMIT_MAX) {
    throw new CatalogPublishSettingsValidationError(
      `Kota ${formatTr(CATALOG_PUBLISH_LIMIT_MIN)} ile ${formatTr(CATALOG_PUBLISH_LIMIT_MAX)} arasında olmalı.`,
    );
  }
  return value;
}

export interface CatalogPublishSettingRow {
  merchantId: number;
  merchantSlug: string;
  merchantName: string;
  /** Yönetimdeki kota; null = ayar yok, gece işi komut satırı değerini kullanır. */
  publishLimit: number | null;
  updatedAt: Date | null;
  /** Son `catalog_auto` koşusu (yalnız özet). */
  lastRunAt: Date | null;
  lastRunStatus: string | null;
  /** Son koşunun kullandığı kota ve kaynağı (`admin` / `cli` / `default`); eski koşuda yok. */
  lastRunLimit: number | null;
  lastRunLimitSource: string | null;
  lastRunPublished: number | null;
}

type Row = {
  merchant_id: number | string;
  slug: string;
  name: string;
  publish_limit: number | string | null;
  updated_at: string | Date | null;
  run_at: string | Date | null;
  run_status: string | null;
  run_limit: string | null;
  run_limit_source: string | null;
  run_published: string | null;
};

function toDate(value: string | Date | null): Date | null {
  if (value === null) return null;
  return value instanceof Date ? value : new Date(value);
}

function toInt(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Kota ayarı olan ya da katalog aktarımı yapılan mağazalar. Son koşu `job_run`'dan okunur
 * (`detail.merchant` ile; eski koşularda mağaza yoksa AliExpress sayılır, `auto.py` ile aynı).
 */
export async function getCatalogPublishSettingsForAdmin(
  db: Pick<Database, "execute">,
  actor: AdminActor,
): Promise<CatalogPublishSettingRow[]> {
  assertCapability(actor, "catalog.write");
  const result = await db.execute<Row>(sql`
    SELECT m.id AS merchant_id, m.slug, m.name,
           s.publish_limit, s.updated_at,
           r.started_at AS run_at, r.status AS run_status,
           r.detail->>'publish_limit' AS run_limit,
           r.detail->>'publish_limit_source' AS run_limit_source,
           r.detail->>'publish_published' AS run_published
      FROM merchant m
      LEFT JOIN catalog_publish_setting s ON s.merchant_id = m.id
      LEFT JOIN LATERAL (
        SELECT j.started_at, j.status, j.detail
          FROM job_run j
         WHERE j.job = 'catalog_auto'
           AND COALESCE(j.detail->>'merchant', 'aliexpress') = m.slug
         ORDER BY j.id DESC
         LIMIT 1
      ) r ON TRUE
     WHERE s.merchant_id IS NOT NULL
        OR EXISTS (SELECT 1 FROM catalog_build_state b WHERE b.merchant_id = m.id)
     ORDER BY m.slug
  `);
  return result.rows.map((row) => ({
    merchantId: Number(row.merchant_id),
    merchantSlug: row.slug,
    merchantName: row.name,
    publishLimit: toInt(row.publish_limit),
    updatedAt: toDate(row.updated_at),
    lastRunAt: toDate(row.run_at),
    lastRunStatus: row.run_status,
    lastRunLimit: toInt(row.run_limit),
    lastRunLimitSource: row.run_limit_source,
    lastRunPublished: toInt(row.run_published),
  }));
}

/** Mağazanın kotasını yazar (yoksa ekler); önce/sonra değeri denetim kaydına girer. */
export async function updateCatalogPublishLimit(
  db: Database,
  actor: AdminActor,
  merchantId: unknown,
  limitInput: unknown,
): Promise<number> {
  assertCapability(actor, "catalog.write");
  const id = Number(merchantId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new CatalogPublishSettingsValidationError("Mağaza geçersiz.");
  }
  const limit = parseCatalogPublishLimit(limitInput);

  return await db.transaction(async (tx) => {
    const found = await tx.execute<{ id: number | string; before: number | string | null }>(sql`
      SELECT m.id, s.publish_limit AS before
        FROM merchant m
        LEFT JOIN catalog_publish_setting s ON s.merchant_id = m.id
       WHERE m.id = ${id}
       FOR UPDATE OF m
    `);
    const row = found.rows[0];
    if (!row) throw new CatalogPublishSettingsValidationError("Mağaza bulunamadı.");
    const now = new Date();
    await tx
      .insert(catalogPublishSetting)
      .values({ merchantId: id, publishLimit: limit, updatedBy: actor.userId, updatedAt: now })
      .onConflictDoUpdate({
        target: catalogPublishSetting.merchantId,
        set: { publishLimit: limit, updatedBy: actor.userId, updatedAt: now },
      });
    await recordAdminEvent(tx, {
      actor,
      action: "catalog_publish.limit_update",
      targetType: "merchant",
      targetId: id,
      before: { publishLimit: toInt(row.before) },
      after: { publishLimit: limit },
    });
    return limit;
  });
}
