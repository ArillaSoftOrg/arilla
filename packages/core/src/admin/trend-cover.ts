/**
 * Trend editoryal kapağı: yükleme, ayarlar ve kaldırma (karar 0318).
 *
 * - Yetki `trends.manage`; bayrak `TREND_COVER_UPLOAD=on` (varsayılan kapalı, kapalıyken hiçbir şey yazılmaz).
 * - Dosya yalnız `processImage` ile çözülür, yeniden kodlanır (EXIF/GPS düşer, SVG yok) ve içerik-adresli
 *   anahtara (`trends/t<id>/<sha256[0:32]>.webp`) yazılır; ham bayt asla saklanmaz. Anahtar değişmezdir.
 * - Eşzamanlılık: satır `FOR UPDATE` + istemcinin gördüğü kapak (`expected`) karşılaştırılır; uyuşmazlık `conflict`.
 *   Hızlı başarısızlıklar (yetki, doğrulama, bulunamadı, çakışma) depoya YAZMADAN önce olur.
 * - Yetim nesne: depo yazımı ile veritabanı işlemi tek atomik adım değildir. Önlem: (1) tüm denetimler yazımdan önce;
 *   (2) yazımdan sonra işlem düşerse ya da `conflict` olursa nesne YALNIZ bu istek yarattıysa (HEAD ile ölçülür) ve hiçbir
 *   trend ona bağlı değilse silinir; (3) bu iki adım ve onay yazımı anahtar başına `pg_advisory_xact_lock` ile
 *   sıralanır, böylece aynı baytları yükleyen eşzamanlı istek silinen nesneye bağlanmaz (işlem içinde HEAD ile doğrulanır,
 *   yoksa yeniden yazılır). Silme başarısız olursa `orphanKey` döner ve günlüğe yazılır; nesne içerik-adreslidir, küçüktür
 *   (≤ 2400 px WebP) ve zararsızdır.
 * - Eski kapak nesnesi değiştirmede SİLİNMEZ (önbellekler/paylaşımlar ona bağlı olabilir).
 */
import { adminAuditEvent, type Database, trend } from "@arilla/db";
import { and, eq, gte, sql } from "drizzle-orm";
import {
  buildMediaKey,
  COVER_MASTER_LONG_EDGE,
  COVER_VARIANT_QUALITY,
  COVER_VARIANT_WIDTHS,
  coverVariantKey,
  coverVariantWidths,
  MEDIA_CACHE_CONTROL,
  MediaImageRejectedError,
  type ObjectStorage,
  processImage,
  resizeToWidth,
} from "../storage/index.ts";
import { type AuditValue, recordAdminEvent } from "./audit.ts";
import { type AdminActor, assertCapability } from "./capabilities.ts";
import { redactText } from "./redact.ts";
import {
  COVER_HOURLY_UPLOAD_CAP,
  COVER_MAX_FILE_BYTES,
  type CoverProvenance,
  checkCoverDimensions,
  type FocalPoint,
  HERO_RECORD_CLEARED,
  isTrendCoverUploadEnabled,
  parseCoverProvenance,
  parseFocalPoint,
} from "./trend-cover-input.ts";
import { TREND_REASON_MAX, TREND_REASON_MIN, TrendValidationError } from "./trends-admin.ts";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** İstemcinin formu açtığı andaki kapak; arada değiştiyse `conflict`. */
export interface ExpectedCover {
  heroImageUrl: string | null;
  heroMediaKey: string | null;
}

export type UploadTrendCoverResult =
  | {
      status: "uploaded";
      key: string;
      url: string;
      width: number;
      height: number;
      bytes: number;
      ratioWarning: boolean;
      /** Nesne depoda zaten vardı (aynı bayt); yeniden yazılmadı. */
      reused: boolean;
    }
  | { status: "unchanged" }
  | { status: "disabled" }
  | { status: "rate_limited" }
  | { status: "not_found" }
  | { status: "conflict"; orphanKey?: string };

export interface UploadTrendCoverInput {
  trendId: unknown;
  expected: unknown;
  file: Buffer;
  provenance: unknown;
  focalX?: unknown;
  focalY?: unknown;
  reason: unknown;
}

/** Depo yazımı başarısız (ağ, yetki, kota). Veritabanında hiçbir şey değişmemiştir. */
export class CoverStorageError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "CoverStorageError";
  }
}

function requireId(value: unknown): number {
  const n =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(n) || n <= 0) throw new TrendValidationError("Trend kimliği geçersiz.");
  return n;
}

function requireReason(value: unknown): string {
  const reason = typeof value === "string" ? value.trim() : "";
  if (reason.length < TREND_REASON_MIN || reason.length > TREND_REASON_MAX) {
    throw new TrendValidationError(
      `Gerekçe ${TREND_REASON_MIN}–${TREND_REASON_MAX} karakter olmalı.`,
    );
  }
  return redactText(reason, TREND_REASON_MAX) ?? reason;
}

function parseExpected(raw: unknown): ExpectedCover {
  if (typeof raw !== "object" || raw === null) {
    throw new TrendValidationError("Beklenen kapak durumu eksik.");
  }
  const o = raw as Record<string, unknown>;
  const text = (v: unknown): string | null => {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v !== "string") throw new TrendValidationError("Beklenen kapak durumu geçersiz.");
    return v;
  };
  return { heroImageUrl: text(o.heroImageUrl), heroMediaKey: text(o.heroMediaKey) };
}

const REJECTION_MESSAGES: Record<MediaImageRejectedError["reason"], string> = {
  too_large: "Dosya çok büyük.",
  decode: "Görsel çözülemedi; bozuk ya da desteklenmeyen dosya.",
  format: "Desteklenmeyen biçim: JPEG, PNG, WebP ya da AVIF yükle (SVG kabul edilmez).",
  too_many_pixels: "Görselin piksel sayısı çok yüksek.",
};

async function lockTrend(tx: Tx, id: number) {
  const rows = await tx
    .select({
      id: trend.id,
      slug: trend.slug,
      heroImageUrl: trend.heroImageUrl,
      heroMediaKey: trend.heroMediaKey,
      heroFocalX: trend.heroFocalX,
      heroFocalY: trend.heroFocalY,
      heroSourceKind: trend.heroSourceKind,
      heroSourceNote: trend.heroSourceNote,
      heroLicenseRef: trend.heroLicenseRef,
      heroAiProvider: trend.heroAiProvider,
      heroAiModel: trend.heroAiModel,
    })
    .from(trend)
    .where(eq(trend.id, id))
    .for("update")
    .limit(1);
  return rows[0] ?? null;
}
type LockedTrend = NonNullable<Awaited<ReturnType<typeof lockTrend>>>;

function matchesExpected(
  row: Pick<LockedTrend, "heroImageUrl" | "heroMediaKey">,
  e: ExpectedCover,
) {
  return row.heroImageUrl === e.heroImageUrl && row.heroMediaKey === e.heroMediaKey;
}

async function advisoryLock(tx: Tx, key: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
}

function auditRecord(row: LockedTrend): Record<string, AuditValue> {
  return {
    heroImageUrl: row.heroImageUrl,
    heroMediaKey: row.heroMediaKey,
    heroSourceKind: row.heroSourceKind,
    heroFocal: row.heroFocalX === null ? null : `${row.heroFocalX},${row.heroFocalY}`,
  };
}

/**
 * Bu istek yarattıysa ve hiçbir trend bağlı değilse nesneyi siler. Anahtar kilidi altında çalışır.
 * Dönüş: silinemediyse anahtar (yetim riski), aksi hâlde `undefined`.
 */
async function cleanupCreatedObject(
  db: Database,
  storage: ObjectStorage,
  key: string,
): Promise<string | undefined> {
  try {
    return await db.transaction(async (tx) => {
      await advisoryLock(tx, key);
      const ref = await tx
        .select({ id: trend.id })
        .from(trend)
        .where(eq(trend.heroMediaKey, key))
        .limit(1);
      if (ref.length > 0) return undefined; // başka istek bağladı: dokunma
      await storage.delete(key);
      for (const width of COVER_VARIANT_WIDTHS) {
        const variant = coverVariantKey(key, width);
        if (variant) await storage.delete(variant);
      }
      return undefined;
    });
  } catch (error) {
    console.warn("[trend-cover] yetim nesne temizlenemedi", { key, name: (error as Error).name });
    return key;
  }
}

export async function uploadTrendCover(
  db: Database,
  storage: ObjectStorage,
  actor: AdminActor,
  input: UploadTrendCoverInput,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<UploadTrendCoverResult> {
  assertCapability(actor, "trends.manage");
  if (!isTrendCoverUploadEnabled(env)) return { status: "disabled" };

  const id = requireId(input.trendId);
  const expected = parseExpected(input.expected);
  const provenance = parseCoverProvenance(input.provenance, { upload: true });
  const focal = parseFocalPoint(input.focalX, input.focalY);
  const reason = requireReason(input.reason);
  if (input.file.byteLength === 0 || input.file.byteLength > COVER_MAX_FILE_BYTES) {
    throw new TrendValidationError(
      `Dosya boyutu 1 bayt ile ${Math.floor(COVER_MAX_FILE_BYTES / 1_000_000)} MB arasında olmalı.`,
    );
  }

  // 1) Hızlı denetim (kilitsiz): depoya yazmadan önce bulunamadı/çakışma.
  const early = await db
    .select({ heroImageUrl: trend.heroImageUrl, heroMediaKey: trend.heroMediaKey })
    .from(trend)
    .where(eq(trend.id, id))
    .limit(1);
  if (!early[0]) return { status: "not_found" };
  if (!matchesExpected(early[0], expected)) return { status: "conflict" };

  // Yönetici başına saatlik yükleme tavanı (başarılı yüklemeler denetim satırından sayılır).
  const since = new Date(Date.now() - 3_600_000);
  const recent = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(adminAuditEvent)
    .where(
      and(
        eq(adminAuditEvent.actorUserId, actor.userId),
        eq(adminAuditEvent.action, "trends.cover_upload"),
        gte(adminAuditEvent.createdAt, since),
      ),
    );
  if ((recent[0]?.n ?? 0) >= COVER_HOURLY_UPLOAD_CAP) return { status: "rate_limited" };

  // 2) Çöz, doğrula, yeniden kodla. Depoya henüz dokunulmadı.
  let image: Awaited<ReturnType<typeof processImage>>;
  try {
    image = await processImage(input.file, {
      format: "webp",
      maxLongEdge: COVER_MASTER_LONG_EDGE,
    });
  } catch (error) {
    if (error instanceof MediaImageRejectedError) {
      throw new TrendValidationError(REJECTION_MESSAGES[error.reason]);
    }
    throw error;
  }
  const dims = checkCoverDimensions(image.width, image.height);
  if (!dims.ok) throw new TrendValidationError(dims.message);
  const key = buildMediaKey({
    namespace: "trends",
    scope: `t${id}`,
    sha256: image.sha256,
    extension: image.extension,
  });
  // Türevler (480/960): master'dan, depoya dokunmadan önce üretilir; anahtarlar master'dan türer.
  const variants: { key: string; bytes: Buffer }[] = [];
  for (const width of coverVariantWidths(image.width)) {
    const variantKey = coverVariantKey(key, width);
    if (!variantKey) throw new Error("kapak türev anahtarı üretilemedi");
    const resized = await resizeToWidth(image.bytes, width, COVER_VARIANT_QUALITY);
    variants.push({ key: variantKey, bytes: resized.bytes });
  }
  const putOne = (objectKey: string, body: Buffer) =>
    storage.put({
      key: objectKey,
      body,
      contentType: image.contentType,
      cacheControl: MEDIA_CACHE_CONTROL,
      metadata: { sha256: image.sha256 },
    });
  /** Eksik türevleri yazar (var olana dokunmaz): master yeniden kullanılsa da set tamamlanır. */
  const ensureVariants = async () => {
    for (const variant of variants) {
      if ((await storage.head(variant.key)) === null) await putOne(variant.key, variant.bytes);
    }
  };
  const put = () =>
    storage.put({
      key,
      body: image.bytes,
      contentType: image.contentType,
      cacheControl: MEDIA_CACHE_CONTROL,
      metadata: { sha256: image.sha256 },
    });

  // 3) Depo yazımı (yalnız yoksa).
  let createdByUs = false;
  try {
    createdByUs = (await storage.head(key)) === null;
    if (createdByUs) await put();
    await ensureVariants();
  } catch (error) {
    // Belirsiz yazım (zaman aşımı) nesneyi bırakmış olabilir: yalnız biz yaratacaktıysak temizle.
    if (createdByUs) await cleanupCreatedObject(db, storage, key);
    throw new CoverStorageError("Görsel depoya yazılamadı.", { cause: error });
  }

  // 4) Veritabanı: tek işlem, anahtar kilidi altında.
  let result: UploadTrendCoverResult;
  try {
    result = await db.transaction(async (tx): Promise<UploadTrendCoverResult> => {
      await advisoryLock(tx, key);
      const current = await lockTrend(tx, id);
      if (!current) return { status: "not_found" };
      if (!matchesExpected(current, expected)) return { status: "conflict" };
      // Temizleyici silmiş olabilir (eşzamanlı yarış): kilit altında doğrula, yoksa yeniden yaz.
      if ((await storage.head(key)) === null) await put();
      await ensureVariants();

      const url = storage.publicUrl(key);
      const same =
        current.heroMediaKey === key &&
        current.heroSourceKind === provenance.kind &&
        current.heroSourceNote === provenance.note &&
        current.heroLicenseRef === provenance.licenseRef &&
        current.heroAiProvider === provenance.aiProvider &&
        current.heroAiModel === provenance.aiModel &&
        (current.heroFocalX ?? null) === (focal?.x ?? null) &&
        (current.heroFocalY ?? null) === (focal?.y ?? null);
      if (same) return { status: "unchanged" };

      await tx
        .update(trend)
        .set({
          heroImageUrl: url,
          heroMediaKey: key,
          heroMediaWidth: image.width,
          heroFocalX: focal?.x ?? null,
          heroFocalY: focal?.y ?? null,
          heroSourceKind: provenance.kind,
          heroSourceNote: provenance.note,
          heroLicenseRef: provenance.licenseRef,
          heroAiProvider: provenance.aiProvider,
          heroAiModel: provenance.aiModel,
          updatedAt: new Date(),
        })
        .where(eq(trend.id, id));
      await recordAdminEvent(tx, {
        actor,
        action: "trends.cover_upload",
        targetType: "trend",
        targetId: id,
        before: { slug: current.slug, ...auditRecord(current) },
        // Not/hak referansı denetime yazılmaz (kişi adı içerebilir); satırın kendisinde durur.
        after: {
          heroImageUrl: url,
          heroMediaKey: key,
          heroSourceKind: provenance.kind,
          heroFocal: focal ? `${focal.x},${focal.y}` : null,
          aiProvider: provenance.aiProvider,
          aiModel: provenance.aiModel,
          hasLicenseRef: provenance.licenseRef !== null,
          width: image.width,
          height: image.height,
          bytes: image.bytes.byteLength,
        },
        reason,
      });
      return {
        status: "uploaded",
        key,
        url,
        width: image.width,
        height: image.height,
        bytes: image.bytes.byteLength,
        ratioWarning: dims.ratioWarning,
        reused: !createdByUs,
      };
    });
  } catch (error) {
    if (createdByUs) await cleanupCreatedObject(db, storage, key);
    throw error;
  }

  if (result.status !== "uploaded" && createdByUs) {
    const orphanKey = await cleanupCreatedObject(db, storage, key);
    if (result.status === "conflict" && orphanKey) return { status: "conflict", orphanKey };
  }
  return result;
}

export type SetTrendCoverSettingsResult =
  | { status: "updated" }
  | { status: "unchanged" }
  | { status: "not_found" }
  | { status: "conflict" }
  | { status: "no_cover" };

/**
 * Var olan kapağın odak noktası ve/veya kaynak kaydı. Yüklenmiş kapakta `legacy_url` yoktur; yüklenmemiş (dış URL)
 * kapakta her tür girilebilir. Görsel ve URL değişmez.
 */
export async function setTrendCoverSettings(
  db: Database,
  actor: AdminActor,
  input: {
    trendId: unknown;
    expected: unknown;
    focalX?: unknown;
    focalY?: unknown;
    provenance?: unknown;
    reason: unknown;
  },
): Promise<SetTrendCoverSettingsResult> {
  assertCapability(actor, "trends.manage");
  const id = requireId(input.trendId);
  const expected = parseExpected(input.expected);
  const reason = requireReason(input.reason);
  const hasFocal = input.focalX !== undefined || input.focalY !== undefined;
  const focal: FocalPoint | null = hasFocal ? parseFocalPoint(input.focalX, input.focalY) : null;
  const hasProvenance = input.provenance !== undefined;
  if (!(hasFocal || hasProvenance)) throw new TrendValidationError("Değiştirilecek bir ayar yok.");

  return db.transaction(async (tx): Promise<SetTrendCoverSettingsResult> => {
    const current = await lockTrend(tx, id);
    if (!current) return { status: "not_found" };
    if (!matchesExpected(current, expected)) return { status: "conflict" };
    if (current.heroImageUrl === null) return { status: "no_cover" };

    let prov: CoverProvenance | null = null;
    if (hasProvenance) {
      prov = parseCoverProvenance(input.provenance, { upload: current.heroMediaKey !== null });
    }
    const patch: Partial<typeof trend.$inferInsert> = {};
    if (hasFocal) {
      patch.heroFocalX = focal?.x ?? null;
      patch.heroFocalY = focal?.y ?? null;
    }
    if (prov) {
      patch.heroSourceKind = prov.kind;
      patch.heroSourceNote = prov.note;
      patch.heroLicenseRef = prov.licenseRef;
      patch.heroAiProvider = prov.aiProvider;
      patch.heroAiModel = prov.aiModel;
    }
    const changed =
      (hasFocal &&
        ((current.heroFocalX ?? null) !== (focal?.x ?? null) ||
          (current.heroFocalY ?? null) !== (focal?.y ?? null))) ||
      (prov !== null &&
        (current.heroSourceKind !== prov.kind ||
          current.heroSourceNote !== prov.note ||
          current.heroLicenseRef !== prov.licenseRef ||
          current.heroAiProvider !== prov.aiProvider ||
          current.heroAiModel !== prov.aiModel));
    if (!changed) return { status: "unchanged" };
    await tx
      .update(trend)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(trend.id, id));
    await recordAdminEvent(tx, {
      actor,
      action: "trends.cover_settings",
      targetType: "trend",
      targetId: id,
      before: { slug: current.slug, ...auditRecord(current) },
      after: {
        heroSourceKind: prov?.kind ?? current.heroSourceKind,
        heroFocal: hasFocal
          ? focal
            ? `${focal.x},${focal.y}`
            : null
          : (auditRecord(current).heroFocal ?? null),
        hasLicenseRef: prov ? prov.licenseRef !== null : current.heroLicenseRef !== null,
      },
      reason,
    });
    return { status: "updated" };
  });
}

export type ClearTrendCoverResult =
  | { status: "cleared" }
  | { status: "unchanged" }
  | { status: "not_found" }
  | { status: "conflict" };

/** Kapağı kaldırır (okuma ürün kolajına/yer tutucuya düşer). Depodaki nesne SİLİNMEZ. */
export async function clearTrendCover(
  db: Database,
  actor: AdminActor,
  input: { trendId: unknown; expected: unknown; reason: unknown },
): Promise<ClearTrendCoverResult> {
  assertCapability(actor, "trends.manage");
  const id = requireId(input.trendId);
  const expected = parseExpected(input.expected);
  const reason = requireReason(input.reason);
  return db.transaction(async (tx): Promise<ClearTrendCoverResult> => {
    const current = await lockTrend(tx, id);
    if (!current) return { status: "not_found" };
    if (!matchesExpected(current, expected)) return { status: "conflict" };
    if (current.heroImageUrl === null) return { status: "unchanged" };
    await tx
      .update(trend)
      .set({ heroImageUrl: null, ...HERO_RECORD_CLEARED, updatedAt: new Date() })
      .where(eq(trend.id, id));
    await recordAdminEvent(tx, {
      actor,
      action: "trends.cover_clear",
      targetType: "trend",
      targetId: id,
      before: { slug: current.slug, ...auditRecord(current) },
      after: { heroImageUrl: null },
      reason,
    });
    return { status: "cleared" };
  });
}
