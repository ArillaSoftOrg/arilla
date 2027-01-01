/**
 * Urun turu uygunlugu (karar 0351): adayin SATTIGI sey, aranan tur mu? Metin aramasi (tam, takma ad,
 * bulanik, gevsetme, genis) ve anlamsal adaylar ayni karari kullanir.
 *
 * Elle yazilmis tur ya da yasak kelime listesi YOKTUR. Tur bilgisi veritabanindan gelir:
 * - kategori agacinin adlari ("Kumaş", "Saat Kordonu", "Palto"): bir adin SON kelimesi bir urun turudur;
 * - `lexicon` es anlam gruplari: turun iki dildeki yuzeyleri ("perde" ~ "curtain").
 *
 * Karar iki isaretten cikar: baslik (tur sozu urunun adi mi, yoksa "for coat" / "süpürge için" gibi yalniz
 * hedef mi) ve kategori (aranan turun ailesiyle uyumlu mu; urun kendi kategorisinin turunu mu adlandiriyor).
 * - `wrong`: elenir. (a) tur yalniz hedef olarak geciyor, (b) tur hic gecmiyor ve kategori celisiyor,
 *   (c) baslik BASKA bir turu adlandiriyor ve urunun kategorisi o turu dogruluyor, (d) tur sozu yalniz
 *   daha uzun baska bir kelimenin basi ("termos" -> "termostat", karar 0362).
 * - `unsure`: tek isaret olumsuz. Elenmez, uygun urunlerin arkasina iner.
 * Kategorisi bos olan urun sirf bu yuzden ne elenir ne de sona iner. Saf modul: I/O ve model yok.
 */
import { type SQL, sql } from "drizzle-orm";
import { colorSurfaces } from "./colors.ts";
import type { LexiconEntry } from "./lexicon.ts";
import { asksForPets, isPetProduct, PET_TITLE_PATTERNS } from "./pet-products.ts";
import { buildTextSlots, foldedTitleExpr, foldForMatch, matchTokens } from "./text-match.ts";

export interface CategoryNode {
  /** `category.id`; bolum aday dali (karar 0353) kimlikle sorgular. */
  id?: number;
  path: string;
  name: string;
}

export interface Taxonomy {
  nodes: readonly CategoryNode[];
  /** Tur sozu (tek ya da iki kelime, katlanmis; `lexicon` karsiliklari dahil) -> kategori yollari. */
  heads: ReadonlyMap<string, readonly string[]>;
  /** Ayni esleme, yalniz yaprak kategoriler: "Kamp", "Bahçe" gibi alan adlari urun turu sayilmaz. */
  products: ReadonlyMap<string, readonly string[]>;
  /** Kok -> ayni urun ailesini anlatan kokler (kendisi dahil): iki agac ortak dugum adlariyla baglanir. */
  bridges: ReadonlyMap<string, ReadonlySet<string>>;
  /** Adlarda ve sozlukte oldugu gibi gecen kelimeler: ek ayirma ("kumasi" -> "kumas", "kuma") bununla secilir. */
  words: ReadonlySet<string>;
  /** Tek basina tur bildirmeyen kap adlari ("seti", "makinesi"). */
  generic: ReadonlySet<string>;
  lexicon: readonly LexiconEntry[];
}

/**
 * Bolum sorgusu (karar 0353): "giyim", "mobilya", "kadın giyim". Aranan sey bir urun turu degil kategori
 * agacinin bir dugumudur; basliktaki ya da magaza/marka adindaki kelime ("Şule Giyim") kanit sayilmaz.
 */
export interface Department {
  /** Bolumun kendi dugumleri: bu kategorideki urun, kelime gecmese de sorguyu karsilar. */
  paths: readonly string[];
  /** Ayni dugumler ve altlari, kimlik olarak (aday dali). */
  categoryIds: readonly number[];
}

export interface TypeProfile {
  department?: Department;
  /** Sorgudaki tur sozu (katlanmis). */
  head: string;
  /** Sorgunun diger sozleri ve karsiliklari ("deri" ~ "leather"): aranan malzeme baska tur sayilmaz. */
  asked: readonly string[];
  /** Alt turlerin adlari: "ayakkabı" icin "sneaker" ("spor ayakkabı" ile ayni grup) baska tur degildir. */
  kin: readonly string[];
  /** Turun yuzeyleri: normalize basliga (`normalizeTitle`) uygulanan PostgreSQL/JS ortak desen govdesi. */
  surfaces: string;
  /** Turu adlandiran kategori yollari. */
  paths: readonly string[];
  /** Agactaki, aranan turle bagi olmayan kokler. Agacta bilinmeyen kok celiski sayilmaz. */
  foreignRoots: readonly string[];
  /**
   * Turun iki dilde de yuzeyi biliniyor mu (`lexicon` grubu)? Degilse Turkce olmayan baslikta "tur gecmiyor"
   * kanit degildir: "tencere kapağı" icin "Glass Lid for Pan" dogru urundur.
   */
  bilingual: boolean;
  /** Sorgu evcil hayvandan soz ediyor mu? Etmiyorsa hayvan urunu geriye iner. */
  pets: boolean;
}

export type TypeFit = "fit" | "unsure" | "wrong";

const rootOf = (path: string): string => path.split("/", 1)[0] as string;
const within = (path: string, parent: string): boolean =>
  path === parent || path.startsWith(`${parent}/`);

/** Turkce iyelik/cogul ve Ingilizce cogul: "kitaplik" ~ "kitapligi", "coat" ~ "coats". Sifat eki (-li) yok. */
const SUFFIX = "(s|es|i|u|si|su|yi|yu|lar|ler|lari|leri)?";

/**
 * Tur sozunun arkasina gelebilen Turkce cekim ve yapim ekleri ("termosu", "termoslarda", "kabanlik").
 * Bunlarla aciklanamayan devam ("termos" + "tat") baska bir kelimedir.
 */
const INFLECTION =
  "(lar|ler)?(i|u|si|su|yi|yu|in|un|nin|nun|a|e|ya|ye|na|ne|da|de|ta|te|dan|den|tan|ten|li|lu|lik|luk|ligi|lugu|la|le|ci|cu|siz|suz|m|n|im|um)*";

function surfacePattern(surface: string): string {
  return surface.endsWith("k")
    ? `(${surface}${SUFFIX}|${surface.slice(0, -1)}g[iu])`
    : `${surface}${SUFFIX}`;
}

/** Iyelik ya da cogul ekli bas isim: "kumasi" -> "kumas", "ortusu" -> "ortu", "koltuklar" -> "koltuk". */
function bareForms(word: string): string[] {
  const out: string[] = [];
  for (const pattern of [/^(.{3,})l[ae]r[iu]?$/, /^(.{2,}[aeiou])s[iu]$/, /^(.{3,})[iu]$/]) {
    const stem = pattern.exec(word)?.[1];
    if (stem) out.push(stem, ...(stem.endsWith("g") ? [`${stem.slice(0, -1)}k`] : []));
  }
  return out;
}

const formsOf = (phrase: string): string[] => {
  const words = phrase.split(" ");
  const last = words.pop() as string;
  return [last, ...bareForms(last)].map((form) => [...words, form].join(" "));
};

/** Sozun kendisi ve yalniz bilinen yalin halleri; hicbiri bilinmiyorsa hepsi ("yemek masasi" -> "masa"). */
function knownForms(phrase: string, taxonomy: Taxonomy): string[] {
  const [self, ...bare] = formsOf(phrase) as [string, ...string[]];
  const known = bare.filter((form) => taxonomy.words.has(lastWord(form)));
  return [self, ...(known.length > 0 ? known : bare)];
}

const surfaceKey = (entry: LexiconEntry): string => matchTokens(entry.surface).join(" ");
const lastWord = (phrase: string): string => phrase.split(" ").at(-1) as string;

/** Es anlam grubu -> katlanmis yuzeyler. */
function synonymGroups(lexicon: readonly LexiconEntry[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const entry of lexicon) {
    if (entry.kind !== "synonym") continue;
    const key = surfaceKey(entry);
    if (key === "") continue;
    groups.set(entry.normalized, [...(groups.get(entry.normalized) ?? []), key]);
  }
  return groups;
}

/** Bu kadar ayri kok aileye yayilan ad ("set", "takım", "makine") urun turu degil, kap addir. */
const GENERIC_FAMILIES = 8;

export function buildTaxonomy(
  nodes: readonly CategoryNode[],
  lexicon: readonly LexiconEntry[] = [],
): Taxonomy {
  const parents = new Set(nodes.map(({ path }) => path.split("/").slice(0, -1).join("/")));
  const children = new Map<string, Set<string>>();
  const heads = new Map<string, Set<string>>();
  const products = new Map<string, Set<string>>();
  const literal = new Set(
    [...synonymGroups(lexicon).values()].flat().flatMap((surface) => surface.split(" ")),
  );
  const alone = new Set<string>();
  const add = (map: Map<string, Set<string>>, key: string, path: string) => {
    const set = map.get(key) ?? new Set<string>();
    set.add(path);
    map.set(key, set);
  };
  for (const { path, name } of nodes) {
    const segments = path.split("/");
    if (segments.length > 1) add(children, rootOf(path), segments.at(-1) as string);
    // "Kaban & Mont", "Ceket ve Yelek": her parca ayri tur.
    for (const part of name.split(/[&,/+]|\sve\s/i)) {
      const words = matchTokens(part);
      for (const word of words) literal.add(word);
      const last = words.at(-1);
      if (last === undefined || last.length < 3) continue;
      if (words.length === 1) alone.add(last);
      const phrases = [last, ...(words.length > 1 ? [words.slice(-2).join(" ")] : [])];
      for (const key of new Set(phrases.flatMap(formsOf))) {
        add(heads, key, path);
        if (!parents.has(path)) add(products, key, path);
      }
    }
  }
  const generic = new Set(
    [...heads]
      .filter(([key, paths]) => {
        const families = new Set([...paths].map(rootOf));
        return !key.includes(" ") && !alone.has(key) && families.size >= GENERIC_FAMILIES;
      })
      .map(([key]) => key),
  );
  // Baslik diliyle bag: "curtain" icin yol, ayni gruptaki "perde"den gelir.
  for (const map of [heads, products])
    for (const surfaces of synonymGroups(lexicon).values()) {
      const paths = new Set(surfaces.flatMap((surface) => [...(map.get(surface) ?? [])]));
      if (paths.size > 0) for (const surface of surfaces) map.set(surface, paths);
    }
  const roots = [...new Set(nodes.map((node) => rootOf(node.path)))];
  const bridges = new Map(
    roots.map((root) => [
      root,
      new Set(
        roots.filter(
          (other) =>
            other === root ||
            [...(children.get(root) ?? [])].some((c) => children.get(other)?.has(c)),
        ),
      ),
    ]),
  );
  const lists = (map: Map<string, Set<string>>) =>
    new Map([...map].map(([key, paths]) => [key, [...paths]]));
  return {
    nodes,
    heads: lists(heads),
    products: lists(products),
    bridges,
    words: literal,
    generic,
    lexicon,
  };
}

const nameParts = (name: string): string[] =>
  name
    .split(/[&,/+]|\sve\s/i)
    .map((part) => matchTokens(part).join(" "))
    .filter(Boolean);

/** Adi (ya da "Ev & Mobilya"daki bir parcasi) tam olarak bu ifade olan dugumler; daha belirgin alt dugum varsa ust dugum duser. */
function namedNodes(phrase: string, taxonomy: Taxonomy): string[] {
  const exact = taxonomy.nodes
    .filter(({ name }) => matchTokens(name).join(" ") === phrase)
    .map(({ path }) => path);
  const partial = taxonomy.nodes
    .filter(({ name }) => nameParts(name).includes(phrase))
    .map(({ path }) => path);
  return [...new Set([...exact, ...partial])].filter(
    (path) => exact.includes(path) || !exact.some((other) => within(other, path)),
  );
}

/**
 * Sorgunun tamami alt dallari olan bir kategori adiysa ve sozluk onu urun turu olarak tanimiyorsa bolum.
 * "ayakkabı" ve "çanta" da ust kategoridir ama sozlukte turdur: basliktaki kelime orada gercek kanittir.
 */
function departmentProfile(phrase: string, taxonomy: Taxonomy): TypeProfile | null {
  const named = namedNodes(phrase, taxonomy);
  if (!named.some((path) => taxonomy.nodes.some((n) => n.path.startsWith(`${path}/`)))) return null;
  const head = lastWord(phrase);
  const known = new Set([phrase, ...knownForms(head, taxonomy)]);
  for (const group of synonymGroups(taxonomy.lexicon).values())
    if (group.some((surface) => known.has(surface))) return null;

  // Ayni aileyi anlatan ikinci agac: "giyim" icin "moda/kadin-giyim". Akraba olmayan aile ("Motosiklet Giyim") girmez.
  const roots = new Set(named.flatMap((p) => [...(taxonomy.bridges.get(rootOf(p)) ?? [])]));
  const siblings = taxonomy.nodes
    .filter(
      ({ path, name }) =>
        roots.has(rootOf(path)) && nameParts(name).some((part) => part.endsWith(` ${phrase}`)),
    )
    .map(({ path }) => path);
  const paths = [...new Set([...named, ...siblings])];
  // "kadın giyim": kitle ayrimi yapmayan agacta ("giyim") urun, niteleyiciyi metninde tasiyorsa uygundur
  // (metin kapisi zaten arar). Dugum o agacta da varsa ("iç giyim") ust bolum eklenmez.
  const parents =
    head === phrase
      ? []
      : namedNodes(head, taxonomy).filter((parent) => !named.some((p) => within(p, parent)));
  return {
    department: {
      paths,
      categoryIds: taxonomy.nodes.flatMap((n) =>
        n.id !== undefined && paths.some((p) => within(n.path, p)) ? [n.id] : [],
      ),
    },
    head,
    asked: [],
    kin: [],
    surfaces: `(${surfacePattern(phrase)})`,
    paths: [...paths, ...parents],
    foreignRoots: [],
    bilingual: false,
    pets: asksForPets(phrase),
  };
}

/**
 * Sorgunun urun turu; taninmiyorsa `null` (hicbir denetim uygulanmaz). `slots`: kapinin kullandigi slotlar
 * (yazim duzeltmesi ve takma ad alternatifleri oradan gelir).
 */
export function typeProfile(
  query: { text: string; slots?: readonly (readonly string[])[] },
  taxonomy: Taxonomy,
): TypeProfile | null {
  // "case for iphone 15": edattan sonrasi hedeftir, tur edattan oncedir.
  const asked = foldForMatch(query.text).split(/\s(?:for|with|without)\s/, 1)[0] as string;
  const department = departmentProfile(matchTokens(asked).join(" "), taxonomy);
  if (department) return department;
  // Bas isimden sonra yalin sayi model adidir ("New Balance 530"); kelime bir urun turu degildir.
  if (/\D \d{2,}$/.test(matchTokens(asked).join(" "))) return null;
  const slots = buildTextSlots(asked, taxonomy.lexicon);
  // Bas isim son slottur (kapiyla ayni kural); yalniz renk ve sayi atlanir. Taninmayan bas isimde
  // ("yazici kartusu") onceki kelimeye DONULMEZ: aranan sey yazici degildir.
  while (slots.length > 0) {
    const word = slots.at(-1)?.[0] ?? "";
    if (!/^[\d ]+$/.test(word) && colorSurfaces(word).length === 0) break;
    slots.pop();
  }
  // Slot kurucu tanidigi turu sona tasir ("supurge hafif" -> supurge). Sorgu iyelik ekli bir adla
  // bitiyorsa ("masa ortusu") tamlamanin bas ismi odur.
  const final = matchTokens(asked).at(-1) as string | undefined;
  const at = final ? slots.findIndex((s) => (s[0] ?? "").split(" ").includes(final)) : -1;
  if (final && at !== -1 && at < slots.length - 1 && bareForms(final).length > 0) {
    if (!formsOf(final).some((form) => taxonomy.words.has(form))) return null;
    slots.push(...slots.splice(at, 1));
  }
  const slot = slots.at(-1);
  if (!slot) return null;
  const head = slot[0] as string;
  const surfaces = new Set(slot.flatMap((surface) => knownForms(surface, taxonomy)));
  let bilingual = false;
  for (const group of synonymGroups(taxonomy.lexicon).values())
    if (knownForms(head, taxonomy).some((form) => group.includes(form))) {
      bilingual = true;
      for (const surface of group) surfaces.add(surface);
    }
  for (const other of query.slots ?? [])
    if (other.some((alternative) => surfaces.has(alternative)))
      for (const alternative of other) surfaces.add(alternative);
  const clean = [...surfaces].filter((surface) => /^[a-z0-9]+( [a-z0-9]+)*$/.test(surface));

  const kin = [...synonymGroups(taxonomy.lexicon).values()]
    .filter((group) => group.some((s) => s.includes(" ") && surfaces.has(lastWord(s))))
    .flat();

  const before = slots.at(-2)?.[0];
  const pair = before === undefined ? null : `${lastWord(before)} ${head}`;
  const single = new Set(clean.flatMap((surface) => taxonomy.heads.get(surface) ?? []));
  const paired = pair ? formsOf(pair).flatMap((form) => taxonomy.heads.get(form) ?? []) : [];
  if (single.size === 0 && paired.length === 0) return null;
  // "Saat Seti", "Kahve Makinesi": agacta hep niteleyiciyle gecen ve cok aileye yayilan ad tek basina tur
  // bildirmez; yalniz ikilisi ("kahve makinesi") agacta varsa denetlenir.
  if (paired.length === 0 && knownForms(head, taxonomy).some((f) => taxonomy.generic.has(f)))
    return null;
  const roots = new Set<string>();
  const allow = (paths: Iterable<string>) => {
    for (const path of paths)
      for (const r of taxonomy.bridges.get(rootOf(path)) ?? []) roots.add(r);
  };
  allow(single);
  allow(paired);
  // "motosiklet ceketi": niteleyicinin ailesi de mesrudur.
  for (const other of slots.slice(0, -1)) allow(taxonomy.heads.get(other[0] as string) ?? []);
  return {
    head,
    asked: slots.slice(0, -1).flat(),
    kin,
    surfaces: `(${clean.map(surfacePattern).join("|")})`,
    // "yemek masasi" agacta varsa tur odur; yoksa bas ismin butun dugumleri.
    paths: paired.length > 0 ? [...new Set(paired)] : [...single],
    foreignRoots: [...taxonomy.bridges.keys()].filter((root) => !roots.has(root)),
    bilingual,
    pets: asksForPets(foldForMatch(query.text)),
  };
}

/** Karsilastirma bicimi: katlanmis, noktalama bosluk, kelime ici tire `~` ("dress-up" -> "dress~up"). */
export function normalizeTitle(title: string): string {
  const joined = foldForMatch(title).replace(/([a-z0-9])-(?=[a-z0-9])/g, "$1~");
  return ` ${joined.replace(/[^a-z0-9~]+/g, " ").trim()} `;
}

/** Tur sozunun urunun hedefi oldugu yapilar (dil bilgisi; kategoriye ozel degil). */
export function targetPatterns(profile: TypeProfile): readonly string[] {
  return [
    ` (for|fits|compatible with)( ${profile.surfaces})+(?=[ ~])`,
    ` ${profile.surfaces} (icin|uyumlu)(?= [a-z0-9])`,
  ];
}

/** Tur sozunun yaninda verilen parca ya da ozellik oldugu yapilar ("pouch with belt", "filtre ozellikli"). */
export function extraPatterns(profile: TypeProfile): readonly string[] {
  return [
    ` (with|without)( ${profile.surfaces})+(?=[ ~])`,
    ` ${profile.surfaces} hediyeli(?= )`,
    // Turkce "with X": "Hepa Filtre ile ...", "Filtre Ozellikli". "ile uyumlu" hedeftir, parca degil.
    ` ${profile.surfaces} (ile(?! uyumlu)|ozellikli|ozelligi|ozellikleriyle)(?= )`,
  ];
}

const strip = (text: string, patterns: readonly string[]): string =>
  patterns.reduce((out, pattern) => out.replace(new RegExp(pattern, "g"), " "), text);

/** Kategori aranan turun kendi dugumlerinden biri mi? */
export function confirmsType(profile: TypeProfile, path: string | null): boolean {
  return path !== null && profile.paths.some((p) => within(path, p));
}

/** Basligin sonunda urun adi sayilmayan sozler: beden, olcu, sayi, seri ve dolgu. */
const TRAILING =
  /^(\d+[a-z]{0,3}|xs|s|m|l|xl|xxl|xxxl|std|standart|beden|numara|adet|model|modeli|seri|serisi)$/;
/** `colorSurfaces`te olmayan ama baslik sonunda renk olarak yazilan sozler. */
const SHADE_WORDS =
  /^(krem|kahve|vizon|bej|ekru|haki|antrasit|fume|lacivert|bordo|turkuaz|renk|renkli)$/;
/** Set/kombin: aranan tur paketin icinde olabilir; bas isim kurali uygulanmaz. */
const BUNDLE = /^(set|seti|takim|takimi|kombin|kombini|paket|paketi|bundle|kit|combo)$/;

/**
 * Basligin bas ismi (son anlamli soz) aranan turden BASKA bir yaprak tur mu ("Kazak Elbise",
 * "Kazak Orgu Bere", "Laptop Standi")? Turkcede ve Ingilizcede bas isim sondadir. Pazar yeri basliklari
 * anahtar kelime yiginidir; bu yuzden yalniz aranan tur son sozun hemen yaninda (en cok bir soz uzakta)
 * ya da ayni ikili daha once gecmisse ("Laptop Cooler ... Cooler") karar verilir. Verilen: o bas isim.
 * Aranan tur hic gecmiyorsa karar `typeFit`indir.
 */
export function otherHeadNoun(
  profile: TypeProfile,
  title: string,
  taxonomy: Taxonomy,
): string | null {
  // "Bilgisayar + Monitor", "Termos, Bardak": liste ya da paket; tek bas isim yoktur.
  if (/[+,/&]/.test(title)) return null;
  const words = leadWords(title);
  if (words.some((word) => BUNDLE.test(word))) return null;
  while (words.length > 0) {
    const tail = words.at(-1) as string;
    if (!TRAILING.test(tail) && !SHADE_WORDS.test(tail) && colorSurfaces(tail).length === 0) break;
    words.pop();
  }
  const last = words.pop();
  if (last === undefined) return null;
  const surface = new RegExp(` ${profile.surfaces} `);
  const asked = (word: string) => surface.test(` ${word} `);
  if (asked(last) || profile.asked.includes(last)) return null;
  // "Kedi Mamasi": cok sozlu aranan ad basligin sonundaysa bas isim aranan turdur.
  if (new RegExp(`(^| )${profile.surfaces}$`).test([...words, last].join(" "))) return null;
  // "Car Phone Holder ... Phone Holder Stand": aranan ad (niteleyici + bas isim) baslikta yineleniyor
  // ve son soz eksizse o soz urunun baska bir adidir.
  const repeated = words.filter(
    (word, i) => profile.asked.includes(word) && asked(words[i + 1] ?? ""),
  ).length;
  if (repeated > 1 && !/[iu]$/.test(last)) return null;
  const near = words.slice(-2).some(asked);
  const paired = words.some((word, i) => asked(word) && words[i + 1] === last);
  if (!near && !paired) return null;
  const forms = knownForms(last, taxonomy);
  if (forms.some((form) => profile.asked.includes(form))) return null;
  return forms.some(
    (form) => !taxonomy.generic.has(form) && otherTypes(profile, form, taxonomy).length > 0,
  )
    ? last
    : null;
}

/** Urunun kategorisi aranan turun ailesiyle celisiyor mu? Bos kategori celiski degildir. */
export function categoryConflicts(profile: TypeProfile, path: string | null): boolean {
  return path !== null && profile.foreignRoots.includes(rootOf(path));
}

/** Edattan onceki kelimeler: sonrasi hedef ya da iceriktir ("Blazer with Belt" kemer degildir). */
function leadWords(title: string): string[] {
  const lead = normalizeTitle(title).split(/ (?:for|fits|with|without) /, 1)[0] as string;
  return lead.split(/[ ~]/).filter(Boolean);
}

/** Basligin adlandirdigi, aranan turle hicbir dugumu paylasmayan urun turlerinin yollari. */
function otherTypes(
  profile: TypeProfile,
  title: string,
  taxonomy: Taxonomy,
  /** Yalniz butun dugumleri baska ailede olan ve sorguda gecmeyen turler. */
  foreignOnly = false,
): string[] {
  const own = (path: string) => profile.paths.some((p) => within(p, path) || within(path, p));
  const words = leadWords(title);
  const out: string[] = [];
  words.forEach((word, i) => {
    for (const phrase of [word, `${word} ${words[i + 1] ?? ""}`]) {
      if (phrase.length < 4) continue;
      const paths = taxonomy.products.get(phrase);
      if (!paths || paths.some(own) || profile.kin.includes(phrase)) continue;
      if (
        foreignOnly &&
        (profile.asked.includes(phrase) || !paths.every((p) => categoryConflicts(profile, p)))
      )
        continue;
      out.push(...paths);
    }
  });
  return out;
}

const TURKISH_LETTER = "[ışğçöüİŞĞÇÖÜ]";

/** "Baslikta tur gecmiyor" kanit sayilir mi: turun o dilde yuzeyi biliniyor olmali. */
function judgesSilence(profile: TypeProfile, title: string): boolean {
  return profile.bilingual || new RegExp(TURKISH_LETTER).test(title);
}

/**
 * Edatsiz kullanim listesi: "Wool Fabric Suit Trousers Trench Coat DIY". Baska ailenin urunu, aranan turden
 * once gecer ve arada en az iki tur daha sayilir. Tek ara soz malzemedir ("Silikon Telefon Kılıfı").
 */
function listsUses(profile: TypeProfile, free: string, taxonomy: Taxonomy): boolean {
  const own = free.search(new RegExp(` ${profile.surfaces}[ ~]`));
  const words = free.slice(0, own).trim().split(/[ ~]/);
  const at = words.findIndex((w) => otherTypes(profile, w, taxonomy, true).length > 0);
  if (at === -1) return false;
  const between = words
    .slice(at + 1)
    .filter((w) => w.length >= 4 && (taxonomy.products.get(w)?.length ?? 0) > 0);
  return new Set(between).size >= 2;
}

/** Baslik aranan turu hedef ya da yan parca olarak degil, urunun kendisi olarak adlandiriyor mu? */
export function namesType(profile: TypeProfile, title: string): boolean {
  const normalized = normalizeTitle(title);
  const free = strip(strip(normalized, targetPatterns(profile)), extraPatterns(profile));
  return new RegExp(` ${profile.surfaces} `).test(free);
}

/** Hayvan icin satilan urun, hayvan sorulmadiysa en iyi ihtimalle "unsure"dur. */
function demotePets(profile: TypeProfile, title: string, fit: TypeFit): TypeFit {
  return fit === "fit" && !profile.pets && isPetProduct(normalizeTitle(title)) ? "unsure" : fit;
}

export function typeFit(
  profile: TypeProfile,
  title: string,
  path: string | null,
  taxonomy: Taxonomy,
): TypeFit {
  return demotePets(profile, title, baseFit(profile, title, path, taxonomy));
}

function baseFit(
  profile: TypeProfile,
  title: string,
  path: string | null,
  taxonomy: Taxonomy,
): TypeFit {
  if (path !== null && profile.paths.some((p) => within(path, p))) return "fit";
  if (profile.department) return "unsure";
  const has = (text: string, end = " ") => new RegExp(` ${profile.surfaces}${end}`).test(text);
  const normalized = normalizeTitle(title);
  const untargeted = strip(normalized, targetPatterns(profile));
  const free = strip(untargeted, extraPatterns(profile));
  const conflicts = categoryConflicts(profile, path);
  // Tire ile baglanan tur sozu ("Dress-up Doll") niteleyicidir; celiski yoksa satici yazimi sayilir.
  const named = has(free) || (!conflicts && has(free, "~"));
  if (!named && has(normalized) && !has(untargeted)) return "wrong";
  // "termos" aramasinda "termostat": tur sozu yalniz daha uzun BASKA bir kelimenin basi olarak geciyor.
  // Metin kapisi benzerlikle gecirir; kategori turu dogrulamiyorsa urun aranan sey degildir.
  if (!named && has(free, "[a-z0-9]") && !has(free, `${INFLECTION}[ ~]`)) return "wrong";
  if (named && !conflicts) {
    // "Wool Fabric for Autumn Jacket Suit Coat": tur yalniz edattan sonra; oncesi baska ailenin urunu.
    const lead = free.split(/ for /, 1)[0] as string;
    const leadOnly = lead !== free && !has(`${lead} `);
    if (path !== null && !leadOnly) return "fit";
    // "Grey With Sequin Tweed Fabric for Coat": "for"dan onceki bolumun tamami okunur, "with" kesmez.
    const before = lead.replace(/ with(out)? /g, " ");
    if (leadOnly) return otherTypes(profile, before, taxonomy, true).length > 0 ? "wrong" : "fit";
    return listsUses(profile, free, taxonomy) ? "unsure" : "fit";
  }
  if (!named && !judgesSilence(profile, title)) return conflicts ? "unsure" : "fit";
  if (!named && conflicts) return "wrong";
  const others = otherTypes(profile, title, taxonomy);
  // Model adiyla satilan urun ("Apple iPhone 15") turunu yazmaz; kategorisi de bossa aleyhine isaret yoktur.
  if (!named && path === null && others.length === 0) return "fit";
  return path !== null && others.some((p) => within(path, p) || within(p, path))
    ? "wrong"
    : "unsure";
}

/**
 * Yalniz anlamsal adaylar icin: metin kaniti zaten yoktur; baslik aranan turu hic anmayip BASKA bir turu
 * adlandiriyorsa ("gri palto" icin "Triko Elbise") kategori bos olsa da urun aranan sey degildir.
 */
export function semanticTypeFit(
  profile: TypeProfile,
  title: string,
  path: string | null,
  taxonomy: Taxonomy,
): TypeFit {
  return demotePets(profile, title, semanticBaseFit(profile, title, path, taxonomy));
}

function semanticBaseFit(
  profile: TypeProfile,
  title: string,
  path: string | null,
  taxonomy: Taxonomy,
): TypeFit {
  const fit = baseFit(profile, title, path, taxonomy);
  // Bolum disindaki bir kategori: ne kelime ne kategori kaniti var.
  if (profile.department) return fit === "unsure" && path !== null ? "wrong" : fit;
  if (fit !== "unsure" || new RegExp(` ${profile.surfaces}[ ~]`).test(normalizeTitle(title)))
    return fit;
  // Akraba tur adi ("bilgisayar" icin "laptop") varsa diger sozler ozelliktir ("... SSD, Çanta").
  const related = leadWords(title).some(
    (word) =>
      profile.kin.includes(word) ||
      (taxonomy.products.get(word) ?? []).some((p) => profile.paths.some((own) => within(p, own))),
  );
  const last = leadWords(title)
    .filter((word) => word.length >= 4 && taxonomy.products.has(word))
    .at(-1);
  return !related && last !== undefined && otherTypes(profile, last, taxonomy).length > 0
    ? "wrong"
    : fit;
}

/** `normalizeTitle` ve `namesType`in SQL karsiliklari. */
function titleSql(profile: TypeProfile, title: SQL) {
  const folded = sql`regexp_replace(${foldedTitleExpr(title)}, '([a-z0-9])-(?=[a-z0-9])', '\\1~', 'g')`;
  const normalized = sql`(' ' || btrim(regexp_replace(${folded}, '[^a-z0-9~]+', ' ', 'g')) || ' ')`;
  const without = (text: SQL, patterns: readonly string[]) =>
    patterns.reduce<SQL>((out, p) => sql`regexp_replace(${out}, ${p}, ' ', 'g')`, text);
  const untargeted = without(normalized, targetPatterns(profile));
  return { normalized, untargeted, free: without(untargeted, extraPatterns(profile)) };
}

export function namesTypeSql(profile: TypeProfile, title: SQL): SQL {
  return sql`(${titleSql(profile, title).free} ~ ${` ${profile.surfaces} `})`;
}

/**
 * `typeFit`in SQL karsiligi: `drop` kesin yanlislari toplamdan ve sayfalamadan once eler, `rank` (0/1) tek
 * isareti olumsuz olani sona indirir. Baska turun adlandirildigi durumlar (kategori agaci gerekir) satirlar
 * okunduktan sonra `typeFit` ile elenir; onlar da burada sona iner.
 */
export function typeFitSql(profile: TypeProfile, title: SQL, path: SQL): { drop: SQL; rank: SQL } {
  const surfaces = ` ${profile.surfaces} `;
  const { normalized, untargeted, free } = titleSql(profile, title);
  const has = (text: SQL, pattern: string = surfaces) => sql`(${text} ~ ${pattern})`;
  const confirmed =
    profile.paths.length === 0
      ? sql`FALSE`
      : sql`COALESCE(${path} = ANY(${sql.param([...profile.paths])}::text[])
          OR ${path} LIKE ANY(${sql.param(profile.paths.map((p) => `${p}/%`))}::text[]), FALSE)`;
  const pet = profile.pets
    ? sql`FALSE`
    : sql`(${normalized} ~ ${PET_TITLE_PATTERNS.map((p) => `(${p})`).join("|")})`;
  if (profile.department)
    return {
      drop: sql`FALSE`,
      rank: sql`(CASE WHEN ${confirmed} AND NOT ${pet} THEN 0 ELSE 1 END)::int`,
    };
  const conflicts =
    profile.foreignRoots.length === 0
      ? sql`FALSE`
      : sql`COALESCE(split_part(${path}, '/', 1) = ANY(${sql.param([...profile.foreignRoots])}::text[]), FALSE)`;
  const silence = profile.bilingual ? sql`TRUE` : sql`(${title} ~ ${TURKISH_LETTER})`;
  const targetOnly = sql`(${has(normalized)} AND NOT ${has(untargeted)})`;
  const hyphened = has(free, ` ${profile.surfaces}~`);
  const lookalike = sql`(${has(free, ` ${profile.surfaces}[a-z0-9]`)} AND NOT ${has(free, ` ${profile.surfaces}${INFLECTION}[ ~]`)})`;
  return {
    drop: sql`(NOT ${confirmed} AND NOT ${has(free)} AND ((${conflicts} AND ${silence}) OR (${targetOnly} AND NOT ${hyphened}) OR ${lookalike}))`,
    rank: sql`(CASE
      WHEN ${pet} THEN 1
      WHEN ${confirmed} THEN 0
      WHEN ${conflicts} THEN 1
      WHEN ${path} IS NOT NULL AND ${silence} AND NOT ${has(free)} AND NOT ${hyphened} THEN 1
      WHEN ${path} IS NULL AND strpos(${free}, ' for ') > 0
        AND ${has(free)}
        AND NOT ${has(sql`(split_part(${free}, ' for ', 1) || ' ')`)} THEN 1
      ELSE 0 END)::int`,
  };
}
