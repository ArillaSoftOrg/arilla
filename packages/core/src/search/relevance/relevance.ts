/**
 * Urun uygunluk dogrulayicisi (karar 0370). Gosterilecek her urun, kullanicinin ZORUNLU kriterleriyle
 * (urun turu, renk, butce, dislama) celismemelidir. Celisen urun elenir, geriye itilmez; sonuc az kalsa da
 * doldurma yoktur.
 *
 * Uc hukum:
 * - `wrong`: olumlu kanit var (baska tur, baska renk, butce disi fiyat, dislanan marka). Elenir.
 * - `unknown`: kanit yok (rengi yazmayan urun). Elenmez, uygunlarin arkasina iner.
 * - `fit`.
 *
 * Saf modul: I/O ve model yok. Sorguya ya da kategoriye ozel liste yoktur; tur bilgisi kategori agaci ve
 * `lexicon`dan (`type-fit.ts`), renk bilgisi genel renk adlarindan gelir.
 */
import { type SQL, sql } from "drizzle-orm";
import { colorSurfaces } from "../colors.ts";
import {
  ACCESSORY_TITLE_PATTERN,
  looksLikeAccessory,
  queryWantsAccessory,
} from "../semantic/accessory-guard.ts";
import { foldedTitleExpr, foldForMatch } from "../text-match.ts";
import {
  categoryConflicts,
  confirmsType,
  namesType,
  namesTypeSql,
  otherHeadNoun,
  type Taxonomy,
  type TypeProfile,
  typeFit,
} from "../type-fit.ts";
import type { SearchConstraints } from "../types.ts";

export type RelevanceMode = "off" | "shadow" | "on";

export function relevanceMode(
  env: Readonly<Record<string, string | undefined>> = process.env,
): RelevanceMode {
  const value = env.SEARCH_RELEVANCE?.trim().toLowerCase();
  return value === "on" || value === "shadow" ? value : "off";
}

export interface Requirement {
  type: { profile: TypeProfile; taxonomy: Taxonomy } | null;
  /** Istenen renk aileleri (bos: renk kriteri yok). */
  wanted: ReadonlySet<string>;
  excluded: ReadonlySet<string>;
  priceMin: number | null;
  priceMax: number | null;
  excludedBrands: readonly string[];
}

/**
 * Renk ailesi -> baslikta o rengi soyleyen sozler. Tonlar ("lacivert") ailesindedir: "mavi" yazan urun
 * "lacivert" isteyen icin baska renk SAYILMAZ (ton belirsizdir). "gold", "rose", "krem" gibi urun adi da
 * olabilen sozler yalniz kendi ailesinde olumlu kanittir (`WEAK_WORDS`).
 */
const FAMILIES: Readonly<Record<string, readonly string[]>> = {
  kirmizi: ["kirmizi", "red", "crimson", "bordo", "burgundy"],
  siyah: ["siyah", "black"],
  beyaz: ["beyaz", "white"],
  mavi: ["mavi", "blue", "lacivert", "navy"],
  yesil: ["yesil", "green", "haki", "khaki"],
  pembe: ["pembe", "pink", "rose"],
  gri: ["gri", "grey", "gray", "antrasit", "anthracite", "fume"],
  sari: ["sari", "yellow"],
  mor: ["mor", "purple", "violet"],
  kahverengi: ["kahverengi", "brown"],
  turuncu: ["turuncu", "orange"],
  altin: ["altin", "gold", "golden"],
  gumus: ["gumus", "silver"],
  bej: ["bej", "beige", "ekru", "ecru"],
  turkuaz: ["turkuaz", "turquoise"],
};

/** Baslikta BASKA renk kaniti sayilmayan sozler (urun hatti, koku, kivam adi olabilir). */
const WEAK_WORDS: ReadonlySet<string> = new Set(["gold", "golden", "rose", "violet", "orange"]);

const STRONG_ACCESSORY = new RegExp(ACCESSORY_TITLE_PATTERN);

const FAMILY_OF = new Map(
  Object.entries(FAMILIES).flatMap(([family, words]) =>
    words.map((word) => [word, family] as const),
  ),
);

/** Cok renkli urun: baslikta baska renk yazmasi istenen rengi dislamaz. */
const MULTI = ["renkli", "renk secenekli", "renk secenegi", "multicolor", "multi color", "renkler"];

/** Bir sozun ardindan gelirse o renk istenmiyor, dislaniyor demektir. */
const NEGATION: ReadonlySet<string> = new Set([
  "olmasin",
  "olmayan",
  "olmadan",
  "haric",
  "disinda",
  "degil",
]);

const wordsOfText = (text: string): string[] =>
  foldForMatch(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** "kirmizili" -> "kirmizi". */
function familyOfWord(word: string): string | undefined {
  return FAMILY_OF.get(word) ?? FAMILY_OF.get(word.replace(/(li|lu)$/, ""));
}

function colorRequirement(
  constraints: SearchConstraints,
): Pick<Requirement, "wanted" | "excluded"> {
  const wanted = new Set<string>();
  const excluded = new Set<string>();
  const words = wordsOfText(constraints.text);
  words.forEach((word, i) => {
    const family = familyOfWord(word);
    if (!family) return;
    // "siyah renk olmayan": olumsuzluk "renk" sozunun arkasindan gelir.
    const next = words[i + 1] === "renk" || words[i + 1] === "renkli" ? words[i + 2] : words[i + 1];
    (NEGATION.has(next ?? "") ? excluded : wanted).add(family);
  });
  for (const color of constraints.filters.color ?? []) {
    const family = FAMILY_OF.get(colorSurfaces(foldForMatch(color))[0] ?? foldForMatch(color));
    if (family) wanted.add(family);
  }
  for (const family of excluded) wanted.delete(family);
  return { wanted, excluded };
}

export function buildRequirement(
  constraints: SearchConstraints,
  type: Requirement["type"],
): Requirement {
  return {
    type,
    ...colorRequirement(constraints),
    priceMin: constraints.filters.price_min ?? null,
    priceMax: constraints.filters.price_max ?? null,
    excludedBrands: (constraints.filters.brand_exclude ?? [])
      .map((brand) => wordsOfText(brand).join(""))
      .filter(Boolean),
  };
}

export interface Candidate {
  title: string;
  brandName: string | null;
  categoryPath: string | null;
  /** Kartta gosterilen fiyat (kurus). */
  price: number | null;
}

export type Verdict = "fit" | "unknown" | "wrong";

export type RelevanceReason =
  | "type"
  | "category"
  | "head_noun"
  | "color"
  | "price"
  | "brand"
  | "type_unsure"
  | "color_unknown";

export interface Judgement {
  verdict: Verdict;
  reason: RelevanceReason | null;
}

const WRONG = (reason: RelevanceReason): Judgement => ({ verdict: "wrong", reason });

/**
 * "Kemer Kayış", "Saat Kordonu" gibi: son soz bir parca adi olsa da urunun kendisini de adlandirabilir.
 * Iyelik eki almis son soz ("Kulaklik Standi", "Ruj Fircasi") baska bir urunu adlandirir ve elenir.
 * Eksiz soz, baslik acik aksesuar isareti tasimiyorsa elenmez (0197/0225 ile ayni tutum).
 */
function sharedPartName(head: string, title: string): boolean {
  return (
    !/[iu]$/.test(head) &&
    queryWantsAccessory(head) &&
    !looksLikeAccessory(title) &&
    !STRONG_ACCESSORY.test(foldForMatch(title))
  );
}

function judgeType(type: NonNullable<Requirement["type"]>, item: Candidate): Judgement {
  const { profile, taxonomy } = type;
  const fit = typeFit(profile, item.title, item.categoryPath, taxonomy);
  if (fit === "wrong") return WRONG("type");
  if (confirmsType(profile, item.categoryPath)) return { verdict: "fit", reason: null };
  // Bolum sorgusunda ("giyim") kanit yalniz kategoridir; basliktaki kelime celiski degildir.
  if (profile.department) return { verdict: "unknown", reason: "type_unsure" };
  // Kategori tek basina yetmez: agacta ayni tur birden cok ailede durabilir (karar 0370).
  if (categoryConflicts(profile, item.categoryPath) && !namesType(profile, item.title))
    return WRONG("category");
  const head = otherHeadNoun(profile, item.title, taxonomy);
  if (head !== null && !sharedPartName(head, item.title)) return WRONG("head_noun");
  return fit === "fit"
    ? { verdict: "fit", reason: null }
    : { verdict: "unknown", reason: "type_unsure" };
}

function judgeColor(requirement: Requirement, item: Candidate): Judgement {
  const { wanted, excluded } = requirement;
  if (wanted.size === 0 && excluded.size === 0) return { verdict: "fit", reason: null };
  const unknown: Judgement = { verdict: "unknown", reason: "color_unknown" };
  // Marka adindaki renk ("Mavi", "Black+Decker") urunun rengi degildir; hukum verilmez.
  if (wordsOfText(item.brandName ?? "").some((word) => familyOfWord(word))) return unknown;
  const words = wordsOfText(item.title);
  const named = new Set<string>();
  const strong = new Set<string>();
  for (const word of words) {
    const family = familyOfWord(word);
    if (!family) continue;
    named.add(family);
    if (!WEAK_WORDS.has(word)) strong.add(family);
  }
  const joined = ` ${words.join(" ")} `;
  const multi = MULTI.some((marker) => joined.includes(` ${marker} `));
  if (wanted.size > 0) {
    if ([...wanted].some((family) => named.has(family))) return { verdict: "fit", reason: null };
    return strong.size > 0 && !multi ? WRONG("color") : unknown;
  }
  // Dislanan renkte zayif soz de kanittir: "altin olmayan" icin "Gold Plated" altindir.
  const evidence = new Set([...strong, ...[...named].filter((family) => excluded.has(family))]);
  return evidence.size > 0 && !multi && [...evidence].every((family) => excluded.has(family))
    ? WRONG("color")
    : { verdict: "fit", reason: null };
}

function judgePrice(requirement: Requirement, price: number | null): Judgement {
  const { priceMin, priceMax } = requirement;
  if (price === null) return { verdict: "fit", reason: null };
  if ((priceMin !== null && price < priceMin) || (priceMax !== null && price > priceMax))
    return WRONG("price");
  return { verdict: "fit", reason: null };
}

function judgeBrand(requirement: Requirement, item: Candidate): Judgement {
  const brand = wordsOfText(item.brandName ?? "").join("");
  const title = ` ${wordsOfText(item.title).join(" ")} `;
  const hit = requirement.excludedBrands.some(
    (excluded) => brand === excluded || title.includes(` ${excluded} `),
  );
  return hit ? WRONG("brand") : { verdict: "fit", reason: null };
}

export function judge(requirement: Requirement, item: Candidate): Judgement {
  const results = [
    requirement.type ? judgeType(requirement.type, item) : null,
    judgeColor(requirement, item),
    judgePrice(requirement, item.price),
    judgeBrand(requirement, item),
  ];
  return (
    results.find((result) => result?.verdict === "wrong") ??
    results.find((result) => result?.verdict === "unknown") ?? { verdict: "fit", reason: null }
  );
}

/**
 * Kesin celiskilerin SQL karsiligi: toplam ve sayfalama dogru kalsin diye satirlar siralamadan once
 * elenir. Yalniz indeksle secilmis adaylar uzerinde suzgectir (aday taramasina GIRMEZ).
 * Kategori agaci kelimeleri gerektiren kurallar (`head_noun`, `type`) `judge` ile uygulanir.
 * `rank` 1: istenen renk basliga yazilmamis (`unknown`).
 */
export function relevanceSql(
  requirement: Requirement,
  columns: { title: SQL; path: SQL; brand: SQL },
): { drop: SQL; rank: SQL } {
  const drops: SQL[] = [];
  let rank = sql`0::int`;
  const profile = requirement.type?.profile;
  if (profile && !profile.department && profile.foreignRoots.length > 0) {
    const confirmed =
      profile.paths.length === 0
        ? sql`FALSE`
        : sql`COALESCE(${columns.path} = ANY(${sql.param([...profile.paths])}::text[])
            OR ${columns.path} LIKE ANY(${sql.param(profile.paths.map((p) => `${p}/%`))}::text[]), FALSE)`;
    drops.push(
      sql`(NOT ${confirmed} AND COALESCE(split_part(${columns.path}, '/', 1) = ANY(${sql.param([...profile.foreignRoots])}::text[]), FALSE)
        AND NOT ${namesTypeSql(profile, columns.title)})`,
    );
  }
  const { wanted, excluded } = requirement;
  if (wanted.size > 0 || excluded.size > 0) {
    const folded = (column: SQL) =>
      sql`(' ' || btrim(regexp_replace(${foldedTitleExpr(column)}, '[^a-z0-9]+', ' ', 'g')) || ' ')`;
    const title = folded(columns.title);
    const pattern = (words: readonly string[]) => ` (${words.join("|")})(li|lu)? `;
    const all = [...FAMILY_OF.keys()];
    const strong = all.filter(
      (word) => !WEAK_WORDS.has(word) && !excluded.has(FAMILY_OF.get(word) as string),
    );
    const strongAll = all.filter((word) => !WEAK_WORDS.has(word));
    const branded = sql`(${folded(sql`COALESCE(${columns.brand}, '')`)} ~ ${pattern(all)})`;
    const multi = sql`(${title} ~ ${` (${MULTI.join("|")}) `})`;
    if (wanted.size > 0) {
      const asked = sql`(${title} ~ ${pattern(all.filter((word) => wanted.has(FAMILY_OF.get(word) as string)))})`;
      drops.push(
        sql`(${title} ~ ${pattern(strongAll)} AND NOT ${asked} AND NOT ${multi} AND NOT ${branded})`,
      );
      rank = sql`(CASE WHEN ${asked} THEN 0 ELSE 1 END)::int`;
    } else {
      const banned = all.filter((word) => excluded.has(FAMILY_OF.get(word) as string));
      drops.push(
        sql`(${title} ~ ${pattern(banned)} AND NOT ${title} ~ ${pattern(strong)} AND NOT ${multi} AND NOT ${branded})`,
      );
    }
  }
  return {
    drop: drops.length === 0 ? sql`FALSE` : sql`(${sql.join(drops, sql` OR `)})`,
    rank,
  };
}

/**
 * Katalog disi ilanlar (canli alisveris, ikinci el): elde yalniz baslik vardir; tur ve butce denetimi kendi
 * katmanlarindadir, burada renk celiskisi elenir.
 */
export function contradictsColor(queryText: string, title: string): boolean {
  const requirement = buildRequirement({ text: queryText, filters: {} }, null);
  return (
    judge(requirement, { title, brandName: null, categoryPath: null, price: null }).verdict ===
    "wrong"
  );
}
