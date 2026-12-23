/**
 * Danışman cevap kalitesi ölçümü (karar 0302, regresyon). Saf: model çağrısı yok. Aynı kanıt kümesi
 * ve aynı ham model çıktısı için doğrulayıcı sonucunu ve gerekçe niteliğini sayılara çevirir; CI'daki
 * regresyon testleri "önce/sonra" karşılaştırması yapar. Bu bir KAPI değil ölçüdür: jenerik gerekçe
 * sayacı sezgiseldir (gerekçe başlığı mı tekrarlıyor, yoksa ek bilgi/karşılaştırma mı veriyor).
 */
import type { EvidenceContext } from "./evidence.ts";
import { validateAdvisor } from "./validate.ts";

export interface AdvisorQuality {
  /** Modelin önerdiği seçim sayısı (ham). */
  proposed: number;
  /** Doğrulamayı geçip gösterilen seçim sayısı. */
  shown: number;
  /** Aday kümede olmayan ürün kimliği gösteren seçim (yanlış ürün referansı). */
  wrongRef: number;
  /** Doğrulayıcının attığı parça/iddia sayısı (desteklenmeyen iddia). */
  unsupported: number;
  /** Gösterilen seçimlerden gerekçesi başlığı tekrarlayanlar. */
  generic: number;
  /** Gösterilen seçimlerden gerekçesi ek bilgi ya da karşılaştırma verenler. */
  informative: number;
  /** Cevabın tamamı gösterilmedi mi (model seçim önerdi ama hiçbiri geçmedi). */
  wholesaleRejected: boolean;
  /** Kendiliğinden danışmanlık: en az bir doğrulanmış seçim gösterildi. */
  proactive: boolean;
}

const STOP = new Set([
  "ile",
  "icin",
  "gore",
  "olan",
  "bir",
  "ve",
  "bu",
  "daha",
  "olarak",
  "listede",
  "listedeki",
  "basliga",
  "basligina",
  "yer",
  "alan",
  "icerir",
  "icerik",
  "sunuyor",
  "sahip",
]);

const fold = (text: string) =>
  text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u");

const words = (text: string): string[] =>
  fold(text)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3 && !STOP.has(word));

/**
 * Gerekçe başlığı tekrarlıyorsa jenerik: başlıkta olmayan içerik sözcüğü azdır ve başlıkta olmayan
 * rakam (fiyat farkı, karşılaştırılan başka ürünün değeri) yoktur.
 */
export function isGenericReason(reason: string, title: string): boolean {
  const known = new Set(words(title));
  const fresh = words(reason).filter((word) => !known.has(word));
  const freshNumbers = fresh.filter((word) => /\d/.test(word));
  return fresh.length < 4 && freshNumbers.length === 0;
}

export function scoreAdvisorOutput(
  raw: unknown,
  context: EvidenceContext,
  options: { maxPicks: number; query?: string },
): AdvisorQuality {
  const proposedPicks =
    typeof raw === "object" && raw !== null && Array.isArray((raw as { picks?: unknown }).picks)
      ? ((raw as { picks: unknown[] }).picks as { item?: unknown }[])
      : [];
  const ids = new Set(context.items.map((item) => item.id));
  const wrongRef = proposedPicks.filter(
    (pick) => typeof pick?.item !== "string" || !ids.has(pick.item),
  ).length;
  const verdict = validateAdvisor(raw, context, options);
  const picks = verdict.view?.picks ?? [];
  const generic = picks.filter((pick) => isGenericReason(pick.reason, pick.title)).length;
  return {
    proposed: proposedPicks.length,
    shown: picks.length,
    wrongRef,
    unsupported: verdict.rejected.length,
    generic,
    informative: picks.length - generic,
    wholesaleRejected: proposedPicks.length > 0 && picks.length === 0,
    proactive: picks.length > 0,
  };
}
