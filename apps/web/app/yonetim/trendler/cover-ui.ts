/**
 * Kapak yönetim ekranının saf yardımcıları (karar 0318): kaynak türüne göre alanlar, istemci tarafı
 * erken doğrulama (asıl doğrulama core'da), odak noktası matematiği ve yükleme hata iletileri.
 */

export type CoverKind =
  | "original"
  | "licensed"
  | "creator_supplied"
  | "ai_generated"
  | "legacy_url";

export const COVER_KIND_LABELS: Record<CoverKind, string> = {
  original: "Özgün (bizim ya da sipariş edilmiş)",
  licensed: "Lisanslı (stok/ajans)",
  creator_supplied: "İçerik üreticisi görseli",
  ai_generated: "Yapay zekâ ile üretilmiş",
  legacy_url: "Eski adres (kaynak bilinmiyor)",
};

export const UPLOAD_KINDS: readonly CoverKind[] = [
  "original",
  "licensed",
  "creator_supplied",
  "ai_generated",
];

export function coverKindLabel(kind: string | null): string {
  return kind && kind in COVER_KIND_LABELS
    ? COVER_KIND_LABELS[kind as CoverKind]
    : "Kaynak kaydı yok";
}

type Need = "hidden" | "optional" | "required";
export interface FieldRules {
  note: Need;
  licenseRef: Need;
  aiProvider: Need;
  aiModel: Need;
  noteLabel: string;
  licenseLabel: string;
}

/** Çekirdekteki `parseCoverProvenance` kurallarının aynası. */
export function fieldRules(kind: CoverKind | ""): FieldRules {
  const base: FieldRules = {
    note: "hidden",
    licenseRef: "hidden",
    aiProvider: "hidden",
    aiModel: "hidden",
    noteLabel: "Kaynak notu",
    licenseLabel: "Hak/lisans referansı",
  };
  switch (kind) {
    case "original":
      return {
        ...base,
        note: "optional",
        noteLabel: "Not (isteğe bağlı): kim hazırladı, hangi çekim",
      };
    case "licensed":
      return {
        ...base,
        note: "required",
        licenseRef: "required",
        noteLabel: "Kaynak (sağlayıcı/ajans adı)",
        licenseLabel: "Lisans referansı (lisans no, sipariş no ya da adres)",
      };
    case "creator_supplied":
      return {
        ...base,
        note: "required",
        licenseRef: "required",
        noteLabel: "İçerik üreticisi (ad ya da hesap)",
        licenseLabel: "Kullanım hakkı kaydı (yazılı izin, e-posta ya da sözleşme referansı)",
      };
    case "ai_generated":
      return {
        ...base,
        note: "optional",
        aiProvider: "required",
        aiModel: "required",
        noteLabel: "Not (isteğe bağlı): istem referansı",
      };
    default:
      return base;
  }
}

export interface ProvenanceForm {
  kind: CoverKind | "";
  note: string;
  licenseRef: string;
  aiProvider: string;
  aiModel: string;
}

export const FIELD_LIMITS = { note: 300, licenseRef: 200, aiProvider: 60, aiModel: 80 } as const;

/** Boş dizi = geçerli. */
export function validateProvenance(form: ProvenanceForm, options: { upload: boolean }): string[] {
  const problems: string[] = [];
  if (!form.kind) return ["Kaynak türünü seç."];
  if (options.upload && form.kind === "legacy_url")
    return ["Yeni yüklemede kaynak türü eski adres olamaz."];
  const rules = fieldRules(form.kind);
  const value = (v: string) => v.trim();
  const check = (need: Need, v: string, label: string, max: number) => {
    if (need === "hidden") return;
    if (need === "required" && value(v) === "") problems.push(`${label} zorunlu.`);
    if (value(v).length > max) problems.push(`${label} en fazla ${max} karakter olmalı.`);
  };
  check(rules.note, form.note, rules.noteLabel.split(" (")[0] ?? "Not", FIELD_LIMITS.note);
  check(rules.licenseRef, form.licenseRef, "Hak/lisans referansı", FIELD_LIMITS.licenseRef);
  check(rules.aiProvider, form.aiProvider, "Yapay zekâ sağlayıcısı", FIELD_LIMITS.aiProvider);
  check(rules.aiModel, form.aiModel, "Yapay zekâ modeli", FIELD_LIMITS.aiModel);
  return problems;
}

/** Gizli alanlar boşaltılarak gönderilir (çekirdek, uygunsuz alanı reddeder). */
export function provenanceForSubmit(form: ProvenanceForm) {
  const rules = fieldRules(form.kind);
  const pick = (need: Need, v: string) => (need === "hidden" ? "" : v.trim());
  return {
    kind: form.kind,
    note: pick(rules.note, form.note),
    licenseRef: pick(rules.licenseRef, form.licenseRef),
    aiProvider: pick(rules.aiProvider, form.aiProvider),
    aiModel: pick(rules.aiModel, form.aiModel),
  };
}

export const MAX_FILE_BYTES = 5_000_000;
export const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;

export interface FileCheck {
  error: string | null;
  warning: string | null;
}

/** Erken kontrol; ölçüler `naturalWidth/Height` ile gelir (çözülemeyen dosyada null). */
export function checkFile(
  file: { size: number; type: string },
  dims: { w: number; h: number } | null,
): FileCheck {
  if (file.size === 0) return { error: "Dosya boş.", warning: null };
  if (file.size > MAX_FILE_BYTES) {
    return { error: `Dosya çok büyük (en fazla ${MAX_FILE_BYTES / 1_000_000} MB).`, warning: null };
  }
  if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
    return {
      error: "Desteklenmeyen biçim: JPEG, PNG, WebP ya da AVIF yükle (SVG kabul edilmez).",
      warning: null,
    };
  }
  if (!dims) return { error: "Görsel okunamadı; bozuk ya da desteklenmeyen dosya.", warning: null };
  const long = Math.max(dims.w, dims.h);
  const short = Math.min(dims.w, dims.h);
  if (long < 1200 || short < 800) {
    return { error: "Görsel çok küçük: en az 1200×800 piksel gerekli.", warning: null };
  }
  const ratio = dims.w / dims.h;
  if (ratio < 0.5 || ratio > 3)
    return { error: "Görselin en-boy oranı çok uç (1:2 ile 3:1 arası olmalı).", warning: null };
  if (Math.abs(ratio - 1.5) / 1.5 > 0.02) {
    return {
      error: null,
      warning:
        "Önerilen master oranı 3:2. Bu görsel farklı oranda: kartlarda odak noktasına göre kırpılır.",
    };
  }
  return { error: null, warning: null };
}

export interface Focal {
  x: number;
  y: number;
}
export const CENTER: Focal = { x: 0.5, y: 0.5 };
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

export function focalFromPointer(
  rect: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): Focal {
  if (rect.width <= 0 || rect.height <= 0) return CENTER;
  return {
    x: round4(clamp01((clientX - rect.left) / rect.width)),
    y: round4(clamp01((clientY - rect.top) / rect.height)),
  };
}

/** Ok tuşu 1 puan, Shift ile 10 puan; Home/End merkez/uç değil, yalnız oklar. Başka tuş: null. */
export function moveFocal(current: Focal, key: string, shift: boolean): Focal | null {
  const step = shift ? 0.1 : 0.01;
  const delta: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  };
  const d = delta[key];
  if (!d) return null;
  return { x: round4(clamp01(current.x + d[0])), y: round4(clamp01(current.y + d[1])) };
}

export const focalPosition = (f: Focal) => `${round4(f.x * 100)}% ${round4(f.y * 100)}%`;
export const percent = (n: number) => Math.round(n * 100);

export const COVER_RATIOS = [
  { id: "4-5", label: "4:5", where: "Üçlü satır kartı", w: 4, h: 5 },
  { id: "7-5", label: "7:5", where: "İkili satır, geniş kart", w: 7, h: 5 },
  { id: "1-1", label: "1:1", where: "İkili satır, dar kart", w: 1, h: 1 },
  { id: "4-3", label: "4:3", where: "Öne çıkan kart", w: 4, h: 3 },
] as const;

/** Yükleme yolunun (`/api/yonetim/trendler/[id]/kapak`) kodlarını Türkçe iletiye çevirir. */
export function uploadErrorMessage(
  status: number,
  body: { error?: string; message?: string } | null,
): string {
  const code = body?.error;
  if (code === "invalid" && body?.message) return body.message;
  switch (code) {
    case "too_large":
      return "Dosya ya da istek çok büyük (dosya en fazla 5 MB).";
    case "fresh_login_required":
      return "Güvenlik için bu işlemden önce yeniden giriş yap (son girişin 1 saatten eski).";
    case "session_expired":
      return "Yönetim oturumun doldu. Yeniden giriş yap.";
    case "conflict":
      return "Kapak bu arada değişti (başka bir sekme ya da yönetici). Sayfayı yenileyip tekrar dene.";
    case "rate_limited":
      return "Saatlik yükleme sınırına ulaşıldı (yönetici başına 30). Biraz sonra tekrar dene.";
    case "storage_unavailable":
      return "Görsel depoya yazılamadı. Birazdan tekrar dene; sürerse altyapı ekibine bildir.";
    case "not_configured":
      return "Görsel deposu bu ortamda yapılandırılmamış.";
    case "not_found":
      return "Kapak yükleme bu ortamda kapalı ya da koleksiyon bulunamadı.";
    case "bad_request":
      return "İstek anlaşılamadı. Dosyayı yeniden seçip tekrar dene.";
    default:
      return status >= 500
        ? "Beklenmeyen bir hata oldu. Tekrar dene; sürerse bildir."
        : "Yükleme tamamlanamadı.";
  }
}
