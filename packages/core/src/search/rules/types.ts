/**
 * Negatif eslesme kural seti (karar 0225): veri bicimi. Saf tipler.
 *
 * Kural kelime degil iliskidir: evrensel aksesuar SINIFI (kilif, filtre, toz torbasi...) dil basina
 * yuzeyleriyle bir kez tanimlanir; urun TURU sinifa kural ile baglanir. `typeId: null` kural her
 * turde gecerlidir (yalniz sinifin `strong` yuzeyleriyle).
 */

export const RULE_LANGS = ["tr", "en", "de"] as const;
export type RuleLang = (typeof RULE_LANGS)[number];

/** `word`: belirtec esit; `stem`: belirtec bununla baslar (Turkce ek); `suffix`: belirtec bununla biter (DE bilesik). */
export const SURFACE_MATCHES = ["word", "stem", "suffix"] as const;
export type SurfaceMatch = (typeof SURFACE_MATCHES)[number];

/** `strong`: her turde aksesuar ifadesi; `weak`: yalniz ilgili tur baglaminda ("case", "cover", "Hulle"). */
export const SURFACE_STRENGTHS = ["strong", "weak"] as const;
export type SurfaceStrength = (typeof SURFACE_STRENGTHS)[number];

export interface RuleSurface {
  /** Katlanmis (`foldForMatch`) metin; bosluklu ifade olabilir (son kelimeye `match` uygulanir). */
  text: string;
  lang: RuleLang;
  match: SurfaceMatch;
  strength: SurfaceStrength;
}

export interface RuleType {
  id: string;
  surfaces: readonly Omit<RuleSurface, "strength">[];
}

export const ACCESSORY_KINDS = [
  "accessory",
  "part",
  "consumable",
  "sample",
  "empty_container",
  "cover",
] as const;
export type AccessoryKind = (typeof ACCESSORY_KINDS)[number];

export interface RuleClass {
  id: string;
  kind: AccessoryKind;
  surfaces: readonly RuleSurface[];
}

export const RULE_BEHAVIORS = ["soft_penalty", "conditional_exclude", "hard_exclude"] as const;
export type RuleBehavior = (typeof RULE_BEHAVIORS)[number];

export interface NegativeRule {
  /** Kararli kimlik (DB satiri ya da yerlesik ad); gozlem sayaclari bununla tutulur. */
  id: string;
  /** null: tum turler (global). */
  typeId: string | null;
  classId: string;
  behavior: RuleBehavior;
  /** `conditional_exclude`: gate'ten gecen ana urun sayisi bu esige ulasirsa elenir. */
  minMainInPool?: number | null;
}

export interface RuleSnapshot {
  /** 0 = koddaki yerlesik set; DB yayinlari 1'den baslar. */
  version: number;
  source: "builtin" | "db";
  types: readonly RuleType[];
  classes: readonly RuleClass[];
  rules: readonly NegativeRule[];
}

/** Kademe/eleme kosulu: `match` uyar ve (varsa) `unless` uymazsa gecerli. POSIX ERE ve JS ortak alt kume. */
export interface RuleClause {
  match: string;
  unless?: string;
}

export type QueryMode = "main" | "accessory";

/** Sorgu basina bir kez hesaplanan kural plani (istek yolunda model yok). */
export interface QueryRulePlan {
  snapshotVersion: number;
  mode: QueryMode;
  headType: string | null;
  requested: readonly string[];
  negated: readonly string[];
  feature: readonly string[];
  /** Kademe 1 (asagi itilir). */
  demote: readonly RuleClause[];
  /** Kademe 2; havuzda en az `minMainInPool` ana urun varsa elenir. */
  conditional: readonly RuleClause[];
  minMainInPool: number | null;
  /** Kesin eleme (acik olumsuzluk ya da `hard_exclude` kurali). */
  exclude: readonly RuleClause[];
  /**
   * Ucuz ve kesin on suzgec (katlanmis TAM basliga): `demote`+`conditional` / `exclude` kosullarinin her
   * biri bu atomlardan birini ister. Uymayan satirda asil ad hesaplanmaz (SQL maliyeti).
   */
  splitGate: string | null;
  excludeGate: string | null;
  /** Uygulanan kural kimlikleri (gozlem). */
  ruleIds: readonly string[];
}

export type TitleOutcome = "main" | "demote" | "conditional" | "exclude";
