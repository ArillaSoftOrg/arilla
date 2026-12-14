/**
 * Urun duzeyinde etiket (karar 0304). Dogruluk kaynagi baslik deseni DEGIL, urunun etiketidir:
 * her urun bir kez etiketlenir (tur, ana urun / aksesuar / parca / belirsiz, alt tur, uyumluluk),
 * sorgu beklentisi bu alanlardan puanlanir.
 *
 * Etiket kurali cok dilli kumeyle aynidir (`../multilingual/schema.ts`): `ai_preliminary` TASLAKTIR,
 * yalniz `human` onayli kayit onayli sayilir. Taslak etiketle olculen mutlak deger kanit degildir;
 * once/sonra farki icin kullanilir.
 */
import { foldForMatch } from "../../text-match.ts";
import { parseCsv } from "../multilingual/labels-csv.ts";
import type { Judgement } from "./judge.ts";

export const PRODUCT_KINDS = ["main", "accessory", "part", "ambiguous", "other"] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

export interface LabeledProduct {
  id: number;
  title: string;
  merchant: string;
  priceKurus: number;
  /** Kesif ailesi (katalog sorgusu); yargiya GIRMEZ. */
  family: string;
  type: string;
  kind: ProductKind;
  subtype?: string;
  compatibleWith?: string[];
  labelSource: "ai_preliminary" | "human";
  annotator?: string;
}

export interface LabeledCatalog {
  format: "arilla.labeled-catalog/v1";
  version: number;
  discoveredAt: string;
  products: LabeledProduct[];
}

/** Sorgunun beklentisi: birincil / ikincil niyet, zorunlu sartlar ve uyumluluk. */
export interface Expectation {
  types: readonly string[];
  role: "main" | "accessory" | "part";
  /** Birincil niyet alt turleri; verilirse diger alt turler `alternative`. */
  primary?: readonly string[];
  /** Ikincil niyet: dogru tur ama kullanicinin genelde bekledigi alt tur degil. */
  secondary?: readonly string[];
  /** Kullanicinin ACIKCA istedigi alt tur: baskasi niteleyici eksigi sayilir. */
  subtype?: readonly string[];
  /** Acik marka sarti (katlanmis metne regex). */
  brand?: string;
  exclude?: string;
  /** Acik cihaz uyumlulugu. */
  device?: string;
  /** Ek acik ozellik sartlari (katlanmis metne regex). */
  attributes?: readonly string[];
}

export interface LabeledJudgement extends Judgement {
  /** Acik zorunlu sart (marka, dislama, uyumluluk) ihlali. */
  violation: boolean;
  /** Belirsiz urun: ne dogru ne sizinti sayilir. */
  uncertain: boolean;
}

export function judgeLabeled(expect: Expectation, product: LabeledProduct): LabeledJudgement {
  const text = foldForMatch(product.title);
  const typeMatch = expect.types.includes(product.type);
  const uncertain = product.kind === "ambiguous";
  const excluded = expect.exclude ? new RegExp(expect.exclude, "i").test(text) : false;
  const violation =
    excluded ||
    (expect.brand !== undefined && !new RegExp(expect.brand, "i").test(text)) ||
    (expect.device !== undefined && !(product.compatibleWith ?? []).includes(expect.device));
  const typeOk = typeMatch && product.kind === expect.role;
  const leak = !typeOk && !uncertain && (product.kind === "accessory" || product.kind === "part");
  const base = { typeOk, leak, excluded: violation, violation, uncertain };
  if (uncertain && typeMatch && !violation) return { ...base, grade: 1, tier: "weak" };
  if (!typeOk || violation) return { ...base, grade: 0, tier: "irrelevant" };
  const sub = product.subtype ?? "";
  if (expect.subtype && !expect.subtype.includes(sub)) return { ...base, grade: 1, tier: "weak" };
  if (expect.attributes?.some((pattern) => !new RegExp(pattern, "i").test(text))) {
    return { ...base, grade: 1, tier: "weak" };
  }
  if (expect.secondary?.includes(sub)) return { ...base, grade: 2, tier: "secondary" };
  const tier = expect.primary && !expect.primary.includes(sub) ? "alternative" : "primary";
  return { ...base, grade: 2, tier };
}

export function validateCatalog(catalog: LabeledCatalog): string[] {
  const errors: string[] = [];
  const ids = new Set<number>();
  const titles = new Set<string>();
  for (const p of catalog.products) {
    if (ids.has(p.id)) errors.push(`${p.id}: tekrarlanan id`);
    ids.add(p.id);
    if (titles.has(p.title)) errors.push(`${p.id}: tekrarlanan baslik`);
    titles.add(p.title);
    if (!PRODUCT_KINDS.includes(p.kind)) errors.push(`${p.id}: gecersiz cins ${p.kind}`);
    if (!p.type) errors.push(`${p.id}: tur yok`);
    if (p.labelSource === "human" && !p.annotator?.trim()) errors.push(`${p.id}: annotator yok`);
  }
  return errors;
}

export const REVIEW_CSV_HEADER = [
  "item_id",
  "title",
  "draft_type",
  "draft_kind",
  "draft_subtype",
  "draft_compatible",
  "type",
  "kind",
  "subtype",
  "compatible",
  "annotator",
  "notes",
] as const;

const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;

/** Insan inceleme paketi (UTF-8 BOM, Excel). Onay: `type` + `kind` + `annotator` doldurulur. */
export function reviewCsv(products: readonly LabeledProduct[]): string {
  const lines = products
    .filter((p) => p.labelSource !== "human")
    .map((p) =>
      [
        String(p.id),
        p.title,
        p.type,
        p.kind,
        p.subtype ?? "",
        (p.compatibleWith ?? []).join(" "),
        "",
        "",
        "",
        "",
        "",
        "",
      ]
        .map(cell)
        .join(","),
    );
  return `﻿${[REVIEW_CSV_HEADER.join(","), ...lines].join("\r\n")}\r\n`;
}

/** Yalniz `type`, `kind` ve `annotator` dolu satirlar onay sayilir; digerleri taslak kalir. */
export function mergeReviewCsv(
  catalog: LabeledCatalog,
  csv: string,
): { catalog: LabeledCatalog; applied: number; errors: string[] } {
  const [header = [], ...rows] = parseCsv(csv);
  const at = (row: string[], name: (typeof REVIEW_CSV_HEADER)[number]) =>
    (row[header.indexOf(name)] ?? "").trim();
  const byId = new Map(catalog.products.map((p) => [p.id, { ...p }]));
  const errors: string[] = [];
  let applied = 0;
  for (const row of rows) {
    const product = byId.get(Number(at(row, "item_id")));
    if (!product) {
      errors.push(`bilinmeyen item_id ${at(row, "item_id")}`);
      continue;
    }
    const type = at(row, "type");
    const kind = at(row, "kind") as ProductKind;
    const annotator = at(row, "annotator");
    if (!type && !kind) continue;
    if (!type || !PRODUCT_KINDS.includes(kind) || !annotator) {
      errors.push(`${product.id}: type, kind (${PRODUCT_KINDS.join("|")}) ve annotator gerekli`);
      continue;
    }
    const subtype = at(row, "subtype");
    const compatible = at(row, "compatible").split(/\s+/).filter(Boolean);
    delete product.subtype;
    delete product.compatibleWith;
    Object.assign(product, {
      type,
      kind,
      labelSource: "human",
      annotator,
      ...(subtype ? { subtype } : {}),
      ...(compatible.length > 0 ? { compatibleWith: compatible } : {}),
    });
    applied += 1;
  }
  return { catalog: { ...catalog, products: [...byId.values()] }, applied, errors };
}
