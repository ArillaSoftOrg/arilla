/**
 * Uzlaştırma, tablo ve rapor doğrulaması (saf). Model yalnız bilgi kimliklerine atıf yapar; tabloyu
 * sunucu kurar. Atıfsız ya da kanıtta olmayan sayı taşıyan cümle atılır.
 */
import { type Aliases, mentionsModel, numbersIn } from "./claims.ts";
import type { Claim, ReportSentence, ResearchReport, Source } from "./types.ts";
import { attributeKey, foldAttribute, measure, normalizeValue } from "./units.ts";

const TIER_ORDER = ["manufacturer", "review", "community", "other", "retailer"];

const firstNumber = (value: string) => Number(numbersIn(normalizeValue(value))[0] ?? Number.NaN);

/** Yuvarlama farkı çelişki değildir (3 kg ≈ 3,08 kg); %5'i aşan fark gösterilir. */
function differs(a: string, b: string): boolean {
  const x = measure(a);
  const y = measure(b);
  if (!x || !y || x.kind !== y.kind) return false;
  return Math.abs(x.amount - y.amount) > 0.05 * Math.max(Math.abs(x.amount), Math.abs(y.amount));
}

const rowKey = (attribute: string) => foldAttribute(attributeKey(attribute));

/**
 * Aynı adlı ama farklı büyüklükteki değerler (W ile AW, puan ile ölçü) ayrı satırdır. Sayısız
 * niteleme o özelliğin en yaygın büyüklüğüne katılır.
 */
function rowKeys(claims: readonly Claim[]): (claim: Claim) => string {
  const seen = new Map<string, Map<string, Set<string>>>();
  for (const claim of claims) {
    const kind = measure(claim.value)?.kind;
    if (kind === undefined) continue;
    const kinds = seen.get(rowKey(claim.attribute)) ?? new Map<string, Set<string>>();
    kinds.set(kind, (kinds.get(kind) ?? new Set()).add(claim.entity));
    seen.set(rowKey(claim.attribute), kinds);
  }
  return (claim) => {
    const name = rowKey(claim.attribute);
    const common = [...(seen.get(name) ?? [])].sort((a, b) => b[1].size - a[1].size)[0]?.[0];
    return `${name}|${measure(claim.value)?.kind ?? common ?? ""}`;
  };
}

/** (model, özellik) başına en güvenilir bilgi; farklı sayı veren kaynaklar gizlenmez. */
export function reconcile(claims: readonly Claim[], sources: readonly Source[]) {
  const rank = new Map(sources.map((s) => [s.id, TIER_ORDER.indexOf(s.tier)]));
  const groups = new Map<string, Claim[]>();
  const specs = claims.filter((c) => c.kind === "spec");
  const keyOf = rowKeys(specs);
  for (const claim of specs) {
    const key = `${keyOf(claim)} ${claim.entity}`;
    groups.set(key, [...(groups.get(key) ?? []), claim]);
  }
  const best: Claim[] = [];
  const conflicts: string[] = [];
  /** Seçilen bilginin kimliği → diğer kaynaklardaki farklı değerler. */
  const alternatives = new Map<string, string[]>();
  /** Farklı değeri taşıyan bilgiler: yazar iki değere de atıf yapabilsin. */
  const disputed: Claim[] = [];
  for (const group of groups.values()) {
    // Ölçülen değer, "mükemmel" gibi nitelemeden önce gelir; eşitlikte kaynak katmanı.
    const vague = (c: Claim) => Number(Number.isNaN(firstNumber(c.value)));
    group.sort(
      (a, b) => vague(a) - vague(b) || (rank.get(a.sourceId) ?? 9) - (rank.get(b.sourceId) ?? 9),
    );
    const first = group[0] as Claim;
    best.push(first);
    const others: string[] = [];
    for (const claim of group.slice(1)) {
      const value = normalizeValue(claim.value);
      if ([first.value, ...others].every((known) => differs(known, value))) {
        others.push(value);
        disputed.push(claim);
      }
    }
    if (others.length === 0) continue;
    alternatives.set(first.id, others.slice(0, 3));
    conflicts.push(
      `${first.entity} · ${first.attribute}: ${[normalizeValue(first.value), ...others].join(" / ")}`,
    );
  }
  return { best, conflicts, alternatives, disputed };
}

const MAX_ROWS = 12;
/** Tabloda yalnız metrik değer; asıl birim kaynak alıntısında durur. */
const metric = (value: string) => value.replace(/\s*\([^()]*(?:lbs?|oz|gal|qt)\.?[^()]*\)/giu, "");

export function buildTable(
  best: readonly Claim[],
  entities: readonly string[],
  alternatives: ReadonlyMap<string, readonly string[]> = new Map(),
): ResearchReport["table"] {
  const rows = new Map<string, { label: string; cells: Claim[] }>();
  const keyOf = rowKeys(best);
  for (const claim of best) {
    const key = keyOf(claim);
    const row = rows.get(key) ?? { label: attributeKey(claim.attribute), cells: [] };
    if (!row.cells.some((c) => c.entity === claim.entity)) row.cells.push(claim);
    rows.set(key, row);
  }
  const covered = (cells: readonly Claim[]) => new Set(cells.map((c) => c.entity));
  const kept = [...rows.entries()].filter(
    ([, row]) => entities.length < 2 || covered(row.cells).size > 1,
  );
  const kind = (key: string) => key.split("|")[1] ?? "";
  const words = (key: string) => (key.split("|")[0] ?? "").split(" ").filter((w) => w !== "ve");
  const extra = new Map<string, string[]>();
  // "ekran boyutu ve çözünürlüğü", "ekran boyutu" satırı aynı ürünleri kapsıyorsa yinelemedir.
  const shown = kept.filter(([key, row]) => {
    const own = words(key);
    const base = kept.find(
      ([other, o]) =>
        other !== key &&
        (kind(key) === "" || kind(other) === kind(key)) &&
        words(other).length < own.length &&
        words(other).every((w) => own.includes(w)) &&
        [...covered(row.cells)].every((e) => covered(o.cells).has(e)),
    );
    if (!base) return true;
    // Yinelenen satır farklı bir değer taşıyorsa değer kaybolmaz.
    for (const cell of row.cells) {
      const main = base[1].cells.find((c) => c.entity === cell.entity);
      const value = normalizeValue(cell.value);
      if (main && differs(main.value, value)) {
        extra.set(main.id, [...(extra.get(main.id) ?? []), value]);
      }
    }
    return false;
  });
  const repeated = (label: string) => shown.filter(([, r]) => r.label === label).length > 1;
  const title = (key: string, label: string) =>
    `${label.charAt(0).toLocaleUpperCase("tr")}${label.slice(1)}${
      repeated(label) && kind(key) ? ` (${kind(key)})` : ""
    }`;
  return shown.slice(0, MAX_ROWS).map(([key, row]) => ({
    attribute: title(key, row.label),
    cells: row.cells.map((c) => {
      const others = [...new Set([...(alternatives.get(c.id) ?? []), ...(extra.get(c.id) ?? [])])];
      return {
        entity: c.entity,
        value: metric(normalizeValue(c.value)),
        claimId: c.id,
        ...(others.length > 0 ? { alternatives: others.slice(0, 3).map(metric) } : {}),
      };
    }),
  }));
}

export function validateSentence(
  sentence: ReportSentence,
  claims: ReadonlyMap<string, Claim>,
  entities: readonly string[],
  aliases: Aliases = {},
): string | null {
  const cited = sentence.claimIds.map((id) => claims.get(id));
  if (cited.length === 0 || cited.some((c) => c === undefined)) return "no_evidence";
  // **kalın** işaretleri model adı ve sayı eşleştirmesini bölmesin.
  const text = sentence.text.replaceAll("**", "");
  const known = cited as Claim[];
  const allowed = new Set(
    known.flatMap((c) => [
      ...numbersIn(c.value),
      // Birim çevirisi (lbs → kg) cümlede kullanılabilir.
      ...numbersIn(normalizeValue(c.value)),
      ...numbersIn(c.quote),
      ...numbersIn(c.entity),
    ]),
  );
  // Yorumda iki kanıt sayısının farkı yazılabilir ("0,42 L daha büyük"); başka yeni sayı yazılamaz.
  if (sentence.inference) {
    const values = known.map((c) => firstNumber(c.value)).filter((n) => !Number.isNaN(n));
    for (const a of values) {
      for (const b of values) {
        if (a > b) allowed.add(String(Math.round((a - b) * 100) / 100));
      }
    }
  }
  for (const entity of entities) {
    if (mentionsModel(entity, text, aliases)) for (const n of numbersIn(entity)) allowed.add(n);
  }
  if (numbersIn(text).some((n) => !allowed.has(n))) return "unevidenced_number";
  // Anılan HER modelin kendi bilgisi olmalı: karşılaştırma tek tarafın kanıtıyla yazılamaz.
  const named = entities.filter((e) => mentionsModel(e, text, aliases));
  if (named.some((e) => !known.some((c) => c.entity === e))) return "wrong_entity_evidence";
  return null;
}
