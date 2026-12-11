/**
 * Uzlaştırma, tablo ve rapor doğrulaması (saf). Model yalnız bilgi kimliklerine atıf yapar; tabloyu
 * sunucu kurar. Atıfsız ya da kanıtta olmayan sayı taşıyan cümle atılır.
 */
import { type Aliases, mentionsModel, numbersIn } from "./claims.ts";
import type { Claim, ReportSentence, ResearchReport, Source } from "./types.ts";

const TIER_ORDER = ["manufacturer", "review", "community", "other", "retailer"];

/** (model, özellik) başına en güvenilir bilgi; farklı sayı veren kaynaklar çelişki sayılır. */
export function reconcile(claims: readonly Claim[], sources: readonly Source[]) {
  const rank = new Map(sources.map((s) => [s.id, TIER_ORDER.indexOf(s.tier)]));
  const groups = new Map<string, Claim[]>();
  for (const claim of claims) {
    if (claim.kind !== "spec") continue;
    const key = `${claim.attribute} ${claim.entity}`;
    groups.set(key, [...(groups.get(key) ?? []), claim]);
  }
  const best: Claim[] = [];
  const conflicts: string[] = [];
  for (const group of groups.values()) {
    group.sort((a, b) => (rank.get(a.sourceId) ?? 9) - (rank.get(b.sourceId) ?? 9));
    const first = group[0] as Claim;
    best.push(first);
    const values = new Set(group.map((c) => numbersIn(c.value).join("/")).filter(Boolean));
    if (values.size > 1) conflicts.push(`${first.entity} · ${first.attribute}`);
  }
  return { best, conflicts };
}

export function buildTable(
  best: readonly Claim[],
  entities: readonly string[],
): ResearchReport["table"] {
  const rows = new Map<string, Claim[]>();
  for (const claim of best)
    rows.set(claim.attribute, [...(rows.get(claim.attribute) ?? []), claim]);
  return [...rows.entries()]
    .filter(([, cells]) => entities.length < 2 || new Set(cells.map((c) => c.entity)).size > 1)
    .map(([attribute, cells]) => ({
      attribute,
      cells: cells.map((c) => ({ entity: c.entity, value: c.value, claimId: c.id })),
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
  const known = cited as Claim[];
  const allowed = new Set(
    known.flatMap((c) => [...numbersIn(c.value), ...numbersIn(c.quote), ...numbersIn(c.entity)]),
  );
  for (const entity of entities) {
    if (mentionsModel(entity, sentence.text, aliases))
      for (const n of numbersIn(entity)) allowed.add(n);
  }
  if (numbersIn(sentence.text).some((n) => !allowed.has(n))) return "unevidenced_number";
  // Anılan HER modelin kendi bilgisi olmalı: karşılaştırma tek tarafın kanıtıyla yazılamaz.
  const named = entities.filter((e) => mentionsModel(e, sentence.text, aliases));
  if (named.some((e) => !known.some((c) => c.entity === e))) return "wrong_entity_evidence";
  return null;
}
