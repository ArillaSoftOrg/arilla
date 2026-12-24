/**
 * Harici (canlı internet) ürünlerde MODEL / NESİL / VARYANT uygunluğu (karar 0321 eki, gerçek E2E 2026-12-22).
 * Saf: DB, ağ, model, ortam yok. YALNIZ canlı alışveriş yolunda kullanılır; katalog araması bunu çağırmaz.
 *
 * Sorun: "iPhone 15" sorgusunda iPhone 16 Pro Max, 15 Pro 1 TB gibi başka nesil/varyantlar ana sonuçta görünüyordu.
 * Kural: sorgu belirli bir numaralı model ailesi (iPhone, Galaxy S/A/Z, Pixel, Redmi Note) ve nesil söylüyorsa
 * başlıktaki aynı ailenin nesli ve varyantı (baz / Plus / Pro / Pro Max / Ultra ...) sorguyla eşleşmelidir. Eşleşmeyen
 * ürün ELENMEZ: "alternatif model" olarak ayrılır ve kullanıcı isterse ayrıca değerlendirilir.
 *
 * Başlık model söylemiyorsa ("Telefon kılıfı" gibi) ya da sorgu numaralı bir aile söylemiyorsa karar `unknown`'dır
 * (kısıtlama yok): kural yalnız açıkça ölçülebildiğinde devreye girer.
 */
import { asciiFold } from "./query.ts";

export interface ModelRef {
  /** `iphone`, `galaxy-s`, `galaxy-a`, `galaxy-z-flip`, `pixel`, `redmi-note` ... */
  family: string;
  /** Nesil numarası ("15", "24"); numarasız alan (SE, Air) için `null`. */
  generation: string | null;
  /** Varyant: "" (baz), `plus`, `pro`, `pro max`, `ultra`, `mini`, `e`, `fe`, `air` ... */
  tier: string;
}

export type ModelFit = "match" | "other_generation" | "other_tier" | "unknown";

const T = "(?![a-z0-9])";

/** Aile başına: sorgu/başlık desenini ve varyant sözlüğünü tanımlar. Katlanmış (ASCII, küçük harf) metinde çalışır. */
interface Family {
  family: (m: RegExpMatchArray) => string;
  pattern: RegExp;
  generation: (m: RegExpMatchArray) => string | null;
  tier: (m: RegExpMatchArray) => string;
}

const FAMILIES: readonly Family[] = [
  {
    // iphone 15 | iphone 15 pro max | iphone 16e | iphone 17 air | iphone 15plus
    family: () => "iphone",
    pattern: new RegExp(
      `(?<![a-z0-9])iphone\\s*(\\d{1,2})\\s*(e${T}|(?:pro\\s*max|promax|pro|plus|max|mini|air)${T})?`,
      "g",
    ),
    generation: (m) => m[1] ?? null,
    tier: (m) => normalizeTier(m[2] ?? ""),
  },
  {
    // galaxy s24 ultra | galaxy a55 | galaxy z flip 5 | galaxy s24 fe | galaxy s24+
    family: (m) => `galaxy-${(m[1] ?? "").replace(/\s+/g, "-")}`,
    pattern: new RegExp(
      `(?<![a-z0-9])galaxy\\s*(s|a|m|z\\s*flip|z\\s*fold)\\s*(\\d{1,2})\\s*(ultra|plus|fe|edge|\\+)?(?![a-z0-9+])`,
      "g",
    ),
    generation: (m) => m[2] ?? null,
    tier: (m) => normalizeTier(m[3] ?? ""),
  },
  {
    family: () => "pixel",
    pattern: new RegExp(`(?<![a-z0-9])pixel\\s*(\\d{1,2})\\s*(pro\\s*xl|pro|xl|a)?${T}`, "g"),
    generation: (m) => m[1] ?? null,
    tier: (m) => normalizeTier(m[2] ?? ""),
  },
  {
    family: () => "redmi-note",
    pattern: new RegExp(
      `(?<![a-z0-9])redmi\\s*note\\s*(\\d{1,2})\\s*(pro\\s*(?:plus|\\+)|pro|plus|\\+)?(?![a-z0-9+])`,
      "g",
    ),
    generation: (m) => m[1] ?? null,
    tier: (m) => normalizeTier(m[2] ?? ""),
  },
];

function normalizeTier(raw: string): string {
  const t = raw.replace(/\s+/g, " ").trim();
  if (t === "") return "";
  if (t === "promax" || t === "pro max" || t === "pro  max") return "pro max";
  if (t === "+" || t === "plus") return "plus";
  if (t === "pro+" || t === "pro plus" || t === "pro +") return "pro plus";
  if (t === "pro xl" || t === "proxl") return "pro xl";
  return t;
}

/** Metindeki tüm model anmaları (aynı ürün birden çok model sayabilir: "15 / 15 Pro uyumlu kılıf"). */
export function modelMentions(text: string): ModelRef[] {
  const folded = asciiFold(text).toLowerCase().replace(/\s+/g, " ");
  const out: ModelRef[] = [];
  for (const spec of FAMILIES) {
    for (const m of folded.matchAll(spec.pattern)) {
      out.push({ family: spec.family(m), generation: spec.generation(m), tier: spec.tier(m) });
    }
  }
  return out;
}

/**
 * Sorgunun istediği model(ler). Sorguda numaralı bir aile yoksa `null` (kısıtlama yok). Birden çok model söylenirse
 * ("iPhone 15 ya da 16 Pro") hepsi istenmiştir; yalnız yinelenenler atılır.
 */
export function wantedModels(queryText: string): ModelRef[] | null {
  const mentions = modelMentions(queryText);
  if (mentions.length === 0) return null;
  const seen = new Set<string>();
  return mentions.filter((m) => {
    const key = `${m.family}|${m.generation}|${m.tier}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Başlığın, istenen modellere göre durumu.
 * - `match`: başlık istenen modellerden birini (nesil VE varyant) söylüyor.
 * - `other_tier`: aynı nesil ama farklı varyant (15 isteyene 15 Pro/Plus/Pro Max).
 * - `other_generation`: aynı aile, farklı nesil (15 isteyene 16).
 * - `unknown`: sorgu model söylemiyor ya da başlıkta aynı ailenin modeli yok (kısıtlama uygulanmaz).
 */
export function compareModel(wanted: readonly ModelRef[] | null, title: string): ModelFit {
  if (wanted === null || wanted.length === 0) return "unknown";
  const families = new Set(wanted.map((w) => w.family));
  const mentions = modelMentions(title).filter((m) => families.has(m.family));
  if (mentions.length === 0) return "unknown";
  const same = (a: ModelRef, b: ModelRef) =>
    a.family === b.family && a.generation === b.generation && a.tier === b.tier;
  if (mentions.some((m) => wanted.some((w) => same(w, m)))) return "match";
  if (
    mentions.some((m) => wanted.some((w) => w.family === m.family && w.generation === m.generation))
  ) {
    return "other_tier";
  }
  return "other_generation";
}
