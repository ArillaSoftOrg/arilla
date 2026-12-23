/**
 * Sorgu kural plani (karar 0225 §3). Saf; model ve veritabani yok.
 *
 * 1. Bas tur: sorguda en sonda gecen tur yuzeyi (Turkce bas isim sonda; "with/mit" sonrasi ozelliktir).
 * 2. Sinif sozleri ayri ayri siniflanir:
 *    - olumsuz: "X olmayan / hariç / değil / dışında", "without / no X", "ohne / kein X" -> sinif ELENIR;
 *    - ozellik: -li/-lu/-siz/-suz ekli ("kılıflı", "fırçasız"), -less ("brushless"), "with/mit X", ya da bas
 *      turden ONCE ve isaretsiz ("filtresi yıkanabilir süpürge") -> koruma acik kalir;
 *    - istek: bas turden sonra ("süpürge toz torbası"), tur yoksa ("dyson v15 yedek filtre"), isaretli
 *      ("yedek", "için", "uyumlu", "for", "für") ya da DE bilesik ("staubsaugerbeutel") -> aksesuar kipi.
 * 3. Aksesuar kipi (istek, dogrulanmis IntentV2 rolu accessory/part ya da 0170'in istek sozleri ozellik/olumsuz
 *    sozler cikarildiktan sonra): kademe yok. Olumsuzlanan sinif her kipte elenir.
 */
import { queryWantsAccessory } from "../semantic/accessory-guard.ts";
import { foldForMatch } from "../text-match.ts";
import {
  anyClassClauses,
  B,
  COOLING_PART_ATOMS,
  COOLING_PART_CLAUSE,
  classAtoms,
  E,
  globalClauses,
  group,
  HEADPHONE_NOISE_ATOMS,
  HEADPHONE_NOISE_CLAUSE,
  headRequiredClause,
  INTERNAL_FAN_ATOMS,
  INTERNAL_FAN_CLAUSE,
  KEYBOARD_NOISE_ATOMS,
  KEYBOARD_NOISE_CLAUSE,
  MOUSE_NOISE_ATOMS,
  MOUSE_NOISE_CLAUSE,
  mergeClauses,
  PHONE_MODEL_ATOMS,
  POWERBANK_NOISE_ATOMS,
  POWERBANK_NOISE_CLAUSE,
  typedClauses,
  VACUUM_PART_ATOMS,
  VACUUM_PART_CLAUSE,
} from "./compile.ts";
import type {
  QueryRulePlan,
  RuleClass,
  RuleClause,
  RuleSnapshot,
  RuleSurface,
  RuleType,
} from "./types.ts";

const NEGATION_AFTER = new Set([
  "olmayan",
  "olmayanlar",
  "olmasin",
  "olmadan",
  "haric",
  "harici",
  "disinda",
  "degil",
]);
const NEGATION_BEFORE = new Set([
  "without",
  "no",
  "not",
  "ohne",
  "kein",
  "keine",
  "keinen",
  "sans",
]);
const FEATURE_BEFORE = new Set(["with", "mit", "w"]);
const REQUEST_BEFORE = new Set(["yedek", "replacement", "spare", "ersatz", "bos", "empty"]);
const REQUEST_AFTER = new Set([
  "icin",
  "uyumlu",
  "uyan",
  "uyar",
  "for",
  "compatible",
  "fur",
  "passend",
  "kompatibel",
]);
const ADJECTIVAL = /^(li|lu|siz|suz|less|los)$/;
const FEATURE_SUFFIX = /^(li|lu|siz|suz|less|los)/;

interface Span {
  start: number;
  end: number;
  /** Son belirtecin yuzeyden sonra kalan eki ("kilifli" -> "li"). */
  rest: string;
  /** Bilesik: yuzey belirtecin sonunda, oncesinde baska govde var ("staubsaugerbeutel"). */
  compoundHead: string;
}

function tokenize(text: string): string[] {
  return foldForMatch(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Yuzeyin belirtec dizisindeki tum gecisleri. */
function findSpans(
  tokens: readonly string[],
  surface: Pick<RuleSurface, "text" | "match">,
): Span[] {
  const words = surface.text.split(" ");
  const spans: Span[] = [];
  for (let i = 0; i + words.length <= tokens.length; i += 1) {
    let ok = true;
    for (let j = 0; j < words.length - 1; j += 1) {
      if (tokens[i + j] !== words[j]) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const token = tokens[i + words.length - 1] as string;
    const last = words[words.length - 1] as string;
    if (surface.match === "word" && token === last) {
      spans.push({ start: i, end: i + words.length - 1, rest: "", compoundHead: "" });
    } else if (surface.match === "stem" && token.startsWith(last)) {
      spans.push({
        start: i,
        end: i + words.length - 1,
        rest: token.slice(last.length),
        compoundHead: "",
      });
    } else if (surface.match === "suffix" && token.endsWith(last)) {
      spans.push({
        start: i,
        end: i + words.length - 1,
        rest: "",
        compoundHead: token.slice(0, token.length - last.length),
      });
    }
  }
  return spans;
}

interface TypeHit {
  type: RuleType;
  start: number;
  end: number;
}

interface ClassHit {
  cls: RuleClass;
  span: Span;
}

function typeHits(tokens: readonly string[], types: readonly RuleType[]): TypeHit[] {
  const hits: TypeHit[] = [];
  for (const type of types) {
    for (const surface of type.surfaces) {
      for (const span of findSpans(tokens, surface)) {
        // Turkce sifat eki alan tur govdesi tur degildir ("sarjli" sarj aleti degil).
        if (ADJECTIVAL.test(span.rest)) continue;
        hits.push({ type, start: span.start, end: span.end });
      }
    }
  }
  return hits;
}

function classHits(tokens: readonly string[], classes: readonly RuleClass[]): ClassHit[] {
  const hits: ClassHit[] = [];
  for (const cls of classes) {
    for (const surface of cls.surfaces) {
      for (const span of findSpans(tokens, surface)) hits.push({ cls, span });
    }
  }
  return hits;
}

const PHONE_MODEL_QUERY = new RegExp(`(^| )(${PHONE_MODEL_ATOMS.join("|")})($| )`);

/** Tur sozu olmayan sorguda telefon model adi: bas tur telefon sayilir. */
function phoneModelHit(tokens: readonly string[], types: readonly RuleType[]): TypeHit | null {
  const type = types.find((t) => t.id === "phone");
  const found = type ? PHONE_MODEL_QUERY.exec(tokens.join(" ")) : null;
  if (!type || !found) return null;
  const before = tokens
    .join(" ")
    .slice(0, found.index + found[0].length)
    .trim();
  const end = before.split(" ").length - 1;
  return { type, start: end, end };
}

type ClassStatus = "negated" | "feature" | "requested";

function classify(
  hit: ClassHit,
  tokens: readonly string[],
  types: readonly TypeHit[],
  headIndex: number | null,
): ClassStatus {
  const { span } = hit;
  const after = tokens[span.end + 1];
  const afterNext = tokens[span.end + 2];
  const before = tokens[span.start - 1];
  if (
    (after && NEGATION_AFTER.has(after)) ||
    (afterNext && NEGATION_AFTER.has(afterNext) && after === "da")
  ) {
    return "negated";
  }
  if (before && NEGATION_BEFORE.has(before)) return "negated";
  // "kilifli", "fircasiz", "kordonlu", "brushless", "kabellos" (ekin ardindan baska ek gelebilir).
  if (FEATURE_SUFFIX.test(span.rest)) return "feature";
  if (before && FEATURE_BEFORE.has(before)) return "feature";
  // Tur + sinif ad obegi: "phone case", "telefon kilifi", "supurge toz torbasi".
  if (types.some((t) => t.end === span.start - 1)) return "requested";
  if (before && REQUEST_BEFORE.has(before)) return "requested";
  if (span.compoundHead !== "") {
    // DE bilesik: govde bir tur ise ("staubsauger"+"beutel") istektir.
    if (types.some((t) => t.start === span.start && t.end === span.end)) return "requested";
  }
  if (headIndex === null) return "requested";
  if (span.start > headIndex) return "requested";
  // Sinif bas turden once: isaret varsa istek ("toz torbasi supurge icin"), yoksa ozellik.
  for (let i = span.end + 1; i < tokens.length; i += 1) {
    if (REQUEST_AFTER.has(tokens[i] as string)) return "requested";
  }
  return "feature";
}

/** Karar 0313: yalniz baska cihaz turu yokken bas tur olan tur. */
const KEYBOARD_TYPE = "keyboard";
const MOUSE_TYPE = "mouse";
/** Karar 0314: baska cihaz turu yokken bas tur olan cevre birimi turleri. */
const PERIPHERAL_TYPES: ReadonlySet<string> = new Set([KEYBOARD_TYPE, MOUSE_TYPE]);
/** Karar 0315: asil adinda tur sozu zorunlu olan turler (yoksa kademe). */
const HEAD_REQUIRED_TYPES: ReadonlySet<string> = new Set([
  KEYBOARD_TYPE,
  MOUSE_TYPE,
  "headphone",
  "powerbank",
]);

/** Karar 0315: kullanici supurge yedek parcasi istiyor ("robot supurge firca", "supurge bataryasi"). */
const WANTS_VACUUM_PART =
  /^(firca[a-z]*|teker[a-z]*|motor[a-z]*|batarya[a-z]*|pil|yedek|parca[a-z]*|filtre[a-z]*|sensor[a-z]*|tutucu|paspas|mop|bez[a-z]*|hazne[a-z]*)$/;
function wantsVacuumPart(tokens: readonly string[]): boolean {
  return tokens.some((t) => WANTS_VACUUM_PART.test(t));
}

/** Kullanici dahili parcayi istiyor: fan ya da islemci/ekran karti sozu. */
const WANTS_INTERNAL =
  /^(fan|fani|fanlar|fanlari|cpu|gpu|islemci|anakart|parca|parcasi|blower|termal|thermal|macun|macunu|heatsink)$/;
const INTERNAL_CLASSES: ReadonlySet<string> = new Set(["laptop_part", "cooler"]);
const EXTERNAL_COOLER = /^(sogutucu[a-z]*|cooler|cooling)$/;

export interface PlanOptions {
  /** Dogrulanmis IntentV2 rolu (0197): accessory/part aksesuar kipidir. */
  role?: "main" | "accessory" | "part" | null | undefined;
  /**
   * Karar 0299 (`SEARCH_QUALITY_V2`): aksesuar kipinde de ISTENMEYEN siniflar asagi itilir (eleme degil):
   * "telefon tutucu" icin telefon kilifi/cuzdan ana sonucun onune gecmez. Istenen sinif ve olumsuzlar haric.
   */
  demoteOtherClasses?: boolean;
  /**
   * Karar 0299 (`SEARCH_QUALITY_V2`): aksesuar kipinde (ornek "laptop cantasi") baslik BASI istenen sinif
   * sozunu tasimiyorsa ("Huawei Matebook ... Notebook + Canta": sinif yalniz paket icerigi) asagi itilir
   * (eleme degil). Basta sinif sozu varsa ("Laptop Backpack") dokunulmaz.
   */
  demoteBareDevice?: boolean;
}

function gate(atoms: ReadonlySet<string>): string | null {
  return atoms.size === 0 ? null : `${B}(${[...atoms].sort().join("|")})${E}`;
}

export function planQuery(
  text: string,
  snapshot: RuleSnapshot,
  options: PlanOptions = {},
): QueryRulePlan {
  const tokens = tokenize(text);
  const allTypeHits = typeHits(tokens, snapshot.types);
  const hits = classHits(tokens, snapshot.classes);
  // Sinif yuzeyinin icinde kalan tur ("bos parfum sisesi" degil ama "power bank" + "battery box"):
  // bilesik belirtecteki tur gecisi sinifa aittir, bas tur sayilmaz.
  const compoundTokens = new Set(
    hits.filter((h) => h.span.compoundHead !== "").map((h) => h.span.start),
  );
  const featureAt = tokens.findIndex((tok) => FEATURE_BEFORE.has(tok));
  // Karar 0314: cevre birimi turu, birden cok kelimelik bir sinif ifadesinin icinde kaliyorsa ("mouse pad",
  // "klavye kilifi") tur degil sinif ifadesinin parcasidir; sorgunun kendi aradigi urun asagi itilmesin.
  const insideClassPhrase = (t: TypeHit) =>
    PERIPHERAL_TYPES.has(t.type.id) &&
    hits.some((h) => h.span.end > h.span.start && h.span.start <= t.start && t.end <= h.span.end);
  const candidateTypes = allTypeHits.filter(
    (t) =>
      !compoundTokens.has(t.start) &&
      (featureAt === -1 || t.start < featureAt) &&
      !insideClassPhrase(t),
  );
  // Karar 0313: "ipad klavye", "laptop klavye" cihaza uyumlu aksesuar sorgusudur; klavye turu yalniz
  // baska bir cihaz turu yokken bas tur olur (onceki davranis bu sorgularda aynen korunur).
  const deviceTypes = candidateTypes.filter((t) => !PERIPHERAL_TYPES.has(t.type.id));
  const types = deviceTypes.length > 0 ? deviceTypes : candidateTypes;
  const worded = types.reduce<TypeHit | null>(
    (best, cur) => (best === null || cur.end > best.end ? cur : best),
    null,
  );
  const head = worded ?? phoneModelHit(tokens, snapshot.types);

  const status = new Map<string, ClassStatus>();
  const weight: Record<ClassStatus, number> = { feature: 1, requested: 2, negated: 3 };
  const consumed = new Set<number>();
  for (const hit of hits) {
    const s = classify(hit, tokens, allTypeHits, head?.end ?? null);
    const prev = status.get(hit.cls.id);
    if (!prev || weight[s] > weight[prev]) status.set(hit.cls.id, s);
    if (s !== "requested") for (let i = hit.span.start; i <= hit.span.end; i += 1) consumed.add(i);
  }
  const ids = (s: ClassStatus) =>
    [...status.entries()]
      .filter(([, v]) => v === s)
      .map(([k]) => k)
      .sort();
  const requested = ids("requested");
  const negated = ids("negated");
  const feature = ids("feature");

  // 0170'in istek sozleri (arac/oto, "aksesuar", "stand"...): ozellik/olumsuz sozler cikarilarak.
  const rest = tokens
    .filter((_, i) => !consumed.has(i))
    .filter((tok) => !NEGATION_AFTER.has(tok) && !NEGATION_BEFORE.has(tok))
    .join(" ");
  const accessoryMode =
    requested.length > 0 ||
    options.role === "accessory" ||
    options.role === "part" ||
    (rest.trim() !== "" && queryWantsAccessory(rest));

  const classById = new Map(snapshot.classes.map((c) => [c.id, c]));
  // On suzgec atomlari: kosullarin hepsi sinif atomu ister; basliktaki hicbir atom yoksa kosul uyamaz.
  const splitAtoms = new Set<string>();
  const excludeAtoms = new Set<string>();
  const exclude: RuleClause[] = negated.flatMap((id) => {
    const cls = classById.get(id);
    if (!cls) return [];
    for (const a of classAtoms(cls, true)) excludeAtoms.add(a);
    return anyClassClauses(cls);
  });
  const ruleIds: string[] = [];
  const demote: RuleClause[] = [];
  const conditional: RuleClause[] = [];
  let minMain: number | null = null;
  // Karar 0297: istenen parcayi ("laptop fani") laptop parca kurali engellemez; harici sogutucu
  // isteyene de (aksesuar kipinde bile) dahili fan ana urun sayilmaz.
  const wantsInternal = tokens.some((t) => WANTS_INTERNAL.test(t));
  if (head?.type.id === "laptop" && !wantsInternal && tokens.some((t) => EXTERNAL_COOLER.test(t))) {
    demote.push(INTERNAL_FAN_CLAUSE, COOLING_PART_CLAUSE);
    ruleIds.push("builtin:laptop:internal_fan", "builtin:laptop:cooling_part");
    for (const a of [...INTERNAL_FAN_ATOMS, ...COOLING_PART_ATOMS]) splitAtoms.add(a);
  }
  if (head && !accessoryMode && HEAD_REQUIRED_TYPES.has(head.type.id)) {
    // Karar 0315: asil adinda tur sozu olmayan baslik (Telefon (Kulaklik Hediyeli)) ana urun degildir.
    const required = headRequiredClause(head.type);
    if (required) {
      demote.push(required.clause);
      ruleIds.push(`builtin:${head.type.id}:head_required`);
      for (const a of required.atoms) splitAtoms.add(a);
    }
  }
  if (head?.type.id === "headphone" && !accessoryMode) {
    demote.push(HEADPHONE_NOISE_CLAUSE);
    ruleIds.push("builtin:headphone:noise");
    for (const a of HEADPHONE_NOISE_ATOMS) splitAtoms.add(a);
  }
  if (head?.type.id === "powerbank" && !accessoryMode) {
    demote.push(POWERBANK_NOISE_CLAUSE);
    ruleIds.push("builtin:powerbank:noise");
    for (const a of POWERBANK_NOISE_ATOMS) splitAtoms.add(a);
  }
  if (head?.type.id === "vacuum" && !accessoryMode && !wantsVacuumPart(tokens)) {
    demote.push(VACUUM_PART_CLAUSE);
    ruleIds.push("builtin:vacuum:part");
    for (const a of VACUUM_PART_ATOMS) splitAtoms.add(a);
  }
  if (head?.type.id === MOUSE_TYPE && !accessoryMode) {
    // Karar 0314: bilgisayar seti ve evcil hayvan "fare" oyuncagi mouse degildir; asagi iner (eleme degil).
    demote.push(MOUSE_NOISE_CLAUSE);
    ruleIds.push("builtin:mouse:noise");
    for (const a of MOUSE_NOISE_ATOMS) splitAtoms.add(a);
  }
  if (head?.type.id === KEYBOARD_TYPE && !accessoryMode) {
    // Karar 0313 (ek): bilgisayar seti, muzik klavyesi, sehpa, hub: klavye degil, asagi iner (eleme degil).
    demote.push(KEYBOARD_NOISE_CLAUSE);
    ruleIds.push("builtin:keyboard:noise");
    for (const a of KEYBOARD_NOISE_ATOMS) splitAtoms.add(a);
  }
  if (accessoryMode && options.demoteBareDevice && head && requested.length > 0 && !wantsInternal) {
    const requestedAtoms = requested.flatMap((id) => {
      const cls = classById.get(id);
      return cls ? classAtoms(cls, true) : [];
    });
    const asked = group(requestedAtoms);
    if (asked !== null) {
      // Baslik basinda ("+" / "with" ten once) istenen sinif sozu yoksa urun cihazin ya da baska seyin
      // kendisidir; sinif sozu yalniz paket/kutu icerigindedir ("Notebook + Canta"). Eleme degil, kademe.
      demote.push({ match: "^", unless: `${B}${asked}${E}` });
      ruleIds.push("quality:bare_device");
      for (const a of requestedAtoms) splitAtoms.add(a);
    }
  }
  if (accessoryMode && options.demoteOtherClasses && head && requested.length > 0) {
    for (const rule of snapshot.rules) {
      if (rule.typeId !== head.type.id || requested.includes(rule.classId)) continue;
      if (negated.includes(rule.classId)) continue;
      if (wantsInternal && rule.typeId === "laptop" && INTERNAL_CLASSES.has(rule.classId)) continue;
      const cls = classById.get(rule.classId);
      if (!cls) continue;
      const clauses = typedClauses(cls, head.type);
      if (clauses.length === 0) continue;
      ruleIds.push(`${rule.id}:other`);
      for (const a of classAtoms(cls, true)) splitAtoms.add(a);
      demote.push(...clauses);
    }
  }
  if (!accessoryMode && tokens.length > 0) {
    for (const rule of snapshot.rules) {
      if (rule.typeId !== null && rule.typeId !== head?.type.id) continue;
      if (wantsInternal && rule.typeId === "laptop" && INTERNAL_CLASSES.has(rule.classId)) continue;
      if (negated.includes(rule.classId)) continue;
      const cls = classById.get(rule.classId);
      if (!cls) continue;
      const clauses =
        rule.typeId === null ? globalClauses(cls) : head ? typedClauses(cls, head.type) : [];
      if (clauses.length === 0) continue;
      ruleIds.push(rule.id);
      const atoms = classAtoms(cls, rule.typeId !== null);
      for (const a of atoms) (rule.behavior === "hard_exclude" ? excludeAtoms : splitAtoms).add(a);
      // Sinif sozu tasimayan uyumluluk hedefi de on suzgecten gecmeli (karar 0295).
      if (rule.typeId === null && cls.id === "accessory") {
        for (const a of ["for", "compatible"]) splitAtoms.add(a);
      }
      if (rule.behavior === "hard_exclude") exclude.push(...clauses);
      else if (rule.behavior === "conditional_exclude") {
        conditional.push(...clauses);
        const k = rule.minMainInPool ?? 10;
        minMain = minMain === null ? k : Math.min(minMain, k);
      } else demote.push(...clauses);
    }
  }
  return {
    snapshotVersion: snapshot.version,
    mode: accessoryMode ? "accessory" : "main",
    headType: head?.type.id ?? null,
    requested,
    negated,
    feature,
    demote: mergeClauses(demote),
    conditional: mergeClauses(conditional),
    minMainInPool: conditional.length > 0 ? minMain : null,
    exclude: mergeClauses(exclude),
    splitGate: gate(splitAtoms),
    excludeGate: gate(excludeAtoms),
    ruleIds: ruleIds.sort(),
  };
}
