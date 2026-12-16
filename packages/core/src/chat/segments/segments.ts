/**
 * Karar 0312 — ortak cevap sözleşmesi: tipli `segments[]`.
 *
 * Bir cevap, bağımsız doğrulanan parçaların birleşimidir. Her parça tam bir bilgi türüne aittir:
 *   P ürün olgusu (katalog kaydında yazan, alıntıyla doğrulanan)   S satıcı iddiası (satıcı ifadesi)
 *   C hesaplanan olgu (sunucu kurar)                               G genel bilgi (ürüne bağlanmaz)
 *   I koşullu çıkarım (çekinceli, kanıta bağlı)                    U kullanıcıya özgü tavsiye
 *   E haricî kaynak iddiası (kaynak bağlantılı)
 *
 * Bu modül yeni bir cevap motoru DEĞİLDİR: mevcut doğrulanmış çıktılardan (advisor `claims`, `guidance`,
 * 0203 cevap paragrafları, araştırma raporu) parça türetir ve parça-düzeyinde YAPISAL denetim uygular
 * (kanıt/kaynak/çekince/sızıntı). Bir geçersiz parça yalnız kendisini düşürür, cevabı değil. Kayıt biçimi
 * DEĞİŞMEZ: eski sohbetler, paylaşım ve geri alma aynen çalışır (parçalar okunurken türetilir).
 *
 * UYARI: Bu denetim YAPISALDIR; anlamsal doğruluk garantisi değildir (örn. alıntının cümleyi gerçekten
 * desteklediğini ya da genel bilginin olgusal doğruluğunu kanıtlamaz).
 */
import { HEDGE_RE, SELLER_CLAIM_RE } from "../advisor/claims-contract.ts";
import type { AdvisorView } from "../advisor/validate.ts";
import { classifyGuidanceText } from "../guidance/guidance.ts";

export const SEGMENT_KINDS = ["P", "S", "C", "G", "I", "U", "E"] as const;
export type SegmentKind = (typeof SEGMENT_KINDS)[number];

export interface Segment {
  kind: SegmentKind;
  text: string;
  /** P/S/I: ürün kanıtı adresleri; E: kaynak kimlikleri/bağlantıları; C/G/U: boş olabilir. */
  refs: string[];
  /** C için: metni sunucu kurdu (model metni değil). */
  assembled?: boolean;
}

export type SegmentDrop =
  | "fact_without_evidence"
  | "seller_without_source"
  | "seller_claim_as_fact"
  | "computed_not_server_built"
  | "general_leaks_product"
  | "inference_unhedged"
  | "inference_without_evidence"
  | "user_leaks_product"
  | "external_without_source"
  | "empty";

export interface SegmentContext {
  /** Gösterilen ürün başlıkları (G/U sızıntı denetimi). */
  shownTitles: readonly string[];
  query?: string;
  brands?: readonly string[];
}

export interface SegmentVerdict {
  segments: Segment[];
  dropped: { kind: SegmentKind; reason: SegmentDrop }[];
}

function fold(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9% ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Gösterilen ürüne/fiyata/kimliğe bağlanıyor mu: genel bilgi ve kullanıcı tavsiyesinde yasak (G→P sızıntısı). */
function leaksProduct(text: string, ctx: SegmentContext): boolean {
  return (
    classifyGuidanceText(text, {
      shownTitles: ctx.shownTitles,
      ...(ctx.query ? { query: ctx.query } : {}),
      ...(ctx.brands ? { brands: ctx.brands } : {}),
    }) !== null
  );
}

/** Tek parçayı yapısal olarak denetler; geçerliyse `null`, değilse düşme nedeni. */
export function checkSegment(segment: Segment, ctx: SegmentContext): SegmentDrop | null {
  const text = segment.text.trim();
  if (text === "") return "empty";
  switch (segment.kind) {
    case "P":
      if (segment.refs.length === 0) return "fact_without_evidence";
      // Satıcı/pazarlama sözcüğü taşıyan cümle olgu (P) olarak sunulamaz: S olmalı (bağımsız doğrulanmış değil).
      return SELLER_CLAIM_RE.test(fold(text)) ? "seller_claim_as_fact" : null;
    case "S":
      return segment.refs.length > 0 ? null : "seller_without_source";
    case "C":
      return segment.assembled === true ? null : "computed_not_server_built";
    case "G":
      return leaksProduct(text, ctx) ? "general_leaks_product" : null;
    case "I":
      if (segment.refs.length === 0) return "inference_without_evidence";
      return HEDGE_RE.test(fold(text)) ? null : "inference_unhedged";
    case "U":
      return leaksProduct(text, ctx) ? "user_leaks_product" : null;
    case "E":
      return segment.refs.length > 0 ? null : "external_without_source";
  }
}

/** Parça-düzeyinde süzme: geçersiz parça yalnız kendisini düşürür. */
export function verifySegments(segments: readonly Segment[], ctx: SegmentContext): SegmentVerdict {
  const kept: Segment[] = [];
  const dropped: SegmentVerdict["dropped"] = [];
  for (const segment of segments) {
    const reason = checkSegment(segment, ctx);
    if (reason) dropped.push({ kind: segment.kind, reason });
    else kept.push(segment);
  }
  return { segments: kept, dropped };
}

const CLAIM_TO_SEGMENT: Record<string, SegmentKind | null> = {
  fact: "P",
  seller: "S",
  computed: "C",
  general: "G",
  inference: "I",
  advice: "U",
  // "unknown": iddia değil, dürüst bir "belirsiz" notudur; parça olmaz (pick.caveat olarak gösterilir).
  unknown: null,
};

/**
 * Danışman görünümünden parçalar (kayıtlı doğrulanmış çıktıdan; eski satırlarda `claims` yoksa `reason`
 * metni yalnız bağlı olduğu kanıtla P olarak okunur). Rehber parçaları G'dir.
 */
export function segmentsFromAdvisor(view: AdvisorView): Segment[] {
  const out: Segment[] = [];
  for (const text of view.guidance ?? []) out.push({ kind: "G", text, refs: [] });
  for (const pick of view.picks) {
    if (pick.claims && pick.claims.length > 0) {
      for (const claim of pick.claims) {
        const kind = CLAIM_TO_SEGMENT[claim.kind] ?? null;
        if (kind === null) continue;
        out.push({
          kind,
          text: claim.text,
          refs: claim.refs,
          ...(claim.assembled ? { assembled: true } : {}),
        });
      }
    } else if (pick.reason.trim() !== "") {
      out.push({ kind: "P", text: pick.reason, refs: pick.refs });
    }
  }
  return out;
}

/** Araştırma raporundan parçalar: her cümle kaynak kimliklerine bağlıysa E. */
export function segmentsFromResearch(report: {
  verdict: { text: string; claimIds: string[]; inference: boolean }[];
  sections: { sentences: { text: string; claimIds: string[]; inference: boolean }[] }[];
}): Segment[] {
  const sentences = [...report.verdict, ...report.sections.flatMap((s) => s.sentences)];
  return sentences.map((s) => ({ kind: "E" as const, text: s.text, refs: s.claimIds }));
}

/** Yalnız tür sayımı (karar kaydı; metin yok). */
export function segmentKindCounts(segments: readonly Segment[]): Record<SegmentKind, number> {
  const counts = Object.fromEntries(SEGMENT_KINDS.map((k) => [k, 0])) as Record<
    SegmentKind,
    number
  >;
  for (const segment of segments) counts[segment.kind] += 1;
  return counts;
}
