/**
 * Trend kapağı girdi sözleşmesi (karar 0318): kaynak/hak kaydı, odak noktası, boyut ve oran kuralları.
 * Saf, veritabanı ve depo bilmez; hem yükleme hem ayar yolu aynı doğrulayıcıyı kullanır.
 */
import type { TrendCoverSourceKind } from "@arilla/db";
import type { FocalPoint } from "./trend-cover-state.ts";
import { TrendValidationError } from "./trends-admin.ts";

export type { FocalPoint, TrendCoverState, TrendCoverView } from "./trend-cover-state.ts";
export { roundFocal, trendCoverState } from "./trend-cover-state.ts";

export const COVER_SOURCE_KINDS = [
  "original",
  "licensed",
  "creator_supplied",
  "ai_generated",
  "legacy_url",
] as const satisfies readonly TrendCoverSourceKind[];

/** Yeni yüklemede `legacy_url` yoktur: yalnız yüklenmemiş (dış URL) eski kapaklar içindir. */
export const COVER_UPLOAD_SOURCE_KINDS = [
  "original",
  "licensed",
  "creator_supplied",
  "ai_generated",
] as const satisfies readonly TrendCoverSourceKind[];

export const COVER_NOTE_MAX = 300;
export const COVER_LICENSE_MAX = 200;
export const COVER_AI_PROVIDER_MAX = 60;
export const COVER_AI_MODEL_MAX = 80;

/**
 * Dosya sınırı. Caddy `request_body max_size 6MB` (ondalık 6.000.000 bayt kabul edilir: daha dar yorum);
 * multipart başlıkları ve metin alanları için pay: dosya 5.000.000, istek 5.100.000, metin alanları ≤ 16 KB.
 */
export const COVER_MAX_FILE_BYTES = 5_000_000;
export const COVER_MAX_REQUEST_BYTES = 5_100_000;
export const COVER_MAX_FIELDS_BYTES = 16_384;

/** Yönetici başına saatlik başarılı yükleme tavanı. */
export const COVER_HOURLY_UPLOAD_CAP = 30;

/** Master oranı 3:2; sapma yalnız uyarıdır (reddedilmez). Uç oranlar reddedilir. */
export const COVER_MASTER_RATIO = 3 / 2;
export const COVER_RATIO_TOLERANCE = 0.02;
export const COVER_MIN_LONG_EDGE = 1200;
export const COVER_MIN_SHORT_EDGE = 800;
export const COVER_RATIO_MIN = 0.5;
export const COVER_RATIO_MAX = 3;

/** Bayrak (varsayılan kapalı). Anahtar yoksa depo yapılandırması zaten hata verir. */
export function isTrendCoverUploadEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.TREND_COVER_UPLOAD?.trim() === "on";
}

export interface CoverProvenance {
  kind: TrendCoverSourceKind;
  note: string | null;
  licenseRef: string | null;
  aiProvider: string | null;
  aiModel: string | null;
}

/** `legacy_url` dahil tüm kayıt alanlarını boşaltır; dış URL değişince ya da kapak kaldırılınca uygulanır. */
export const HERO_RECORD_CLEARED = {
  heroMediaKey: null,
  heroMediaWidth: null,
  heroFocalX: null,
  heroFocalY: null,
  heroSourceKind: null,
  heroSourceNote: null,
  heroLicenseRef: null,
  heroAiProvider: null,
  heroAiModel: null,
} as const;

function optionalText(value: unknown, label: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new TrendValidationError(`${label} geçersiz.`);
  // biome-ignore lint/suspicious/noControlCharactersInRegex: kontrol karakteri reddi kasıtlı.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    throw new TrendValidationError(`${label} geçersiz karakter içeriyor.`);
  }
  const text = value.trim().replace(/\s+/g, " ");
  if (text === "") return null;
  if (text.length > max)
    throw new TrendValidationError(`${label} en fazla ${max} karakter olmalı.`);
  return text;
}

function required(text: string | null, label: string): string {
  if (text === null) throw new TrendValidationError(`${label} zorunlu.`);
  return text;
}

/**
 * Kaynak türüne göre zorunlu/yasak alanlar (veritabanı kısıtlarıyla aynı kural, ama Türkçe ileti):
 * - `original`: not isteğe bağlı.
 * - `licensed`: kaynak notu (sağlayıcı) + hak/lisans referansı zorunlu.
 * - `creator_supplied`: içerik üreticisi notu + kullanım hakkı referansı zorunlu.
 * - `ai_generated`: sağlayıcı + model zorunlu; hak referansı yok.
 * - `legacy_url`: yalnız yüklenmemiş kapak için; not/hak/AI kaydı yok.
 */
export function parseCoverProvenance(raw: unknown, options: { upload: boolean }): CoverProvenance {
  if (typeof raw !== "object" || raw === null) {
    throw new TrendValidationError("Kaynak türü zorunlu.");
  }
  const input = raw as Record<string, unknown>;
  const kind = input.kind;
  const allowed: readonly string[] = options.upload
    ? COVER_UPLOAD_SOURCE_KINDS
    : COVER_SOURCE_KINDS;
  if (typeof kind !== "string" || !allowed.includes(kind)) {
    throw new TrendValidationError(
      options.upload
        ? "Kaynak türü zorunlu: özgün, lisanslı, içerik üreticisi ya da yapay zekâ."
        : "Kaynak türü geçersiz.",
    );
  }
  const note = optionalText(input.note, "Kaynak notu", COVER_NOTE_MAX);
  const licenseRef = optionalText(input.licenseRef, "Hak/lisans referansı", COVER_LICENSE_MAX);
  const aiProvider = optionalText(
    input.aiProvider,
    "Yapay zekâ sağlayıcısı",
    COVER_AI_PROVIDER_MAX,
  );
  const aiModel = optionalText(input.aiModel, "Yapay zekâ modeli", COVER_AI_MODEL_MAX);
  const k = kind as TrendCoverSourceKind;

  if (k === "ai_generated") {
    required(aiProvider, "Yapay zekâ sağlayıcısı");
    required(aiModel, "Yapay zekâ modeli");
    if (licenseRef !== null) {
      throw new TrendValidationError("Yapay zekâ görselinde hak/lisans referansı girilmez.");
    }
  } else if (aiProvider !== null || aiModel !== null) {
    throw new TrendValidationError("Sağlayıcı/model yalnız yapay zekâ kaynağında girilir.");
  }
  if (k === "licensed") {
    required(note, "Lisanslı görselde kaynak (sağlayıcı) notu");
    required(licenseRef, "Lisanslı görselde hak/lisans referansı");
  }
  if (k === "creator_supplied") {
    required(note, "İçerik üreticisi görselinde üretici notu");
    required(licenseRef, "İçerik üreticisi görselinde kullanım hakkı referansı");
  }
  if (k === "legacy_url" && (note !== null || licenseRef !== null)) {
    throw new TrendValidationError("Eski URL kapağı için not ve hak referansı girilmez.");
  }
  return { kind: k, note, licenseRef, aiProvider, aiModel };
}

/** İkisi birlikte verilir ya da hiçbiri; 0–1 arası sonlu sayı. `null` = merkez. */
export function parseFocalPoint(x: unknown, y: unknown): FocalPoint | null {
  const blank = (v: unknown) => v === null || v === undefined || v === "";
  if (blank(x) && blank(y)) return null;
  if (blank(x) || blank(y))
    throw new TrendValidationError("Odak noktası x ve y birlikte verilmeli.");
  const nx = typeof x === "number" ? x : typeof x === "string" ? Number(x) : Number.NaN;
  const ny = typeof y === "number" ? y : typeof y === "string" ? Number(y) : Number.NaN;
  const ok = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1;
  if (!(ok(nx) && ok(ny))) throw new TrendValidationError("Odak noktası 0 ile 1 arasında olmalı.");
  // 4 ondalık yeter; REAL depolamada gürültü olmasın.
  return { x: Math.round(nx * 10_000) / 10_000, y: Math.round(ny * 10_000) / 10_000 };
}

export type CoverDimensionCheck =
  | { ok: true; ratioWarning: boolean }
  | { ok: false; message: string };

/** Küçük/uç oranlı görseli reddeder; 3:2'den ±%2'den fazla sapma yalnız uyarıdır. */
export function checkCoverDimensions(width: number, height: number): CoverDimensionCheck {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  if (long < COVER_MIN_LONG_EDGE || short < COVER_MIN_SHORT_EDGE) {
    return {
      ok: false,
      message: `Görsel çok küçük: en az ${COVER_MIN_LONG_EDGE}×${COVER_MIN_SHORT_EDGE} piksel gerekli.`,
    };
  }
  const ratio = width / height;
  if (ratio < COVER_RATIO_MIN || ratio > COVER_RATIO_MAX) {
    return { ok: false, message: "Görselin en-boy oranı çok uç; 1:2 ile 3:1 arasında olmalı." };
  }
  return {
    ok: true,
    ratioWarning: Math.abs(ratio - COVER_MASTER_RATIO) / COVER_MASTER_RATIO > COVER_RATIO_TOLERANCE,
  };
}
