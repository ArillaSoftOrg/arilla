/**
 * `external_click` saklama süresi: 90 gün (karar 0325). Silme, tabloya DELETE yetkisi VERMEDEN, dar SECURITY DEFINER işleviyle
 * (`purge_external_click`, migration 0158) yapılır; 90 günlük eşik işlevin İÇİNDE sabittir, bu dosya onu değiştiremez.
 * Günlük `/api/cron/cleanup-auth` işinden çağrılır (yeni cron yok), yalıtılmış adımdır: hata diğer saklama işlerini durdurmaz.
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";

export const EXTERNAL_CLICK_RETENTION_DAYS = 90;
const BATCH_SIZE = 5_000;
const MAX_BATCHES = 20;

export interface ExternalClickPurgeResult {
  deleted: number;
  /** Parti tavanına ulaşıldı; kalan satırlar ertesi koşuda silinir. */
  truncated: boolean;
}

export async function purgeExpiredExternalClicks(
  db: Pick<Database, "execute">,
  options: { batchSize?: number; maxBatches?: number } = {},
): Promise<ExternalClickPurgeResult> {
  const batchSize = options.batchSize ?? BATCH_SIZE;
  const maxBatches = options.maxBatches ?? MAX_BATCHES;
  let deleted = 0;
  for (let batch = 0; batch < maxBatches; batch++) {
    const result = await db.execute(sql`SELECT purge_external_click(${batchSize}) AS n`);
    const n = Number((result.rows[0] as { n?: unknown } | undefined)?.n ?? 0);
    deleted += n;
    if (n < batchSize) return { deleted, truncated: false };
  }
  return { deleted, truncated: true };
}

export async function purgeExpiredExternalClicksSafely(
  db: Pick<Database, "execute">,
  options: { batchSize?: number; maxBatches?: number } = {},
): Promise<ExternalClickPurgeResult & { failed: string | null }> {
  try {
    return { ...(await purgeExpiredExternalClicks(db, options)), failed: null };
  } catch (error) {
    const code =
      (error as { cause?: { code?: string } })?.cause?.code ??
      (error as { code?: string })?.code ??
      "error";
    console.warn(
      "[live] external_click retention failed",
      error instanceof Error ? error.name : "unknown",
      code,
    );
    return { deleted: 0, truncated: false, failed: code };
  }
}
