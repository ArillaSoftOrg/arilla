/**
 * Kural seti derleyicisi (karar 0225): yuzeyler -> baslik desenleri (POSIX ERE ve JS ortak alt kume).
 *
 * Ayni desen metin yolunda (PostgreSQL `~`) ve anlamsal/hybrid yolunda (JS `RegExp`) kullanilir; desen
 * yalniz katlanmis basligin kural asil adina (`ruleHead`) uygulanir. Lookahead, `\b`, geri referans
 * kullanilmaz. Sinir: `(^|[^a-z0-9])` ... `($|[^a-z0-9])`.
 *
 * Tur bagli kural (bas tur T, sinif C) basligi su durumlarda aksesuar sayar:
 *  1. T'den hemen sonra (en fazla bir belirtec arayla) C: "supurge hortumu", "vacuum cleaner hose";
 *  2. C'den sonra (en fazla uc belirtec) uyumluluk isareti: "toz torbasi philips uyumlu", "filter for";
 *  3. on isaretten (yedek, replacement, bos, empty) sonra C: "yedek filtre", "bos parfum sisesi";
 *  4. C var ama baslikta T hic yok: "toz torbasi 10 adet";
 *  5. DE bilesik: T govdesi ve C sonegi tek belirtecte: "staubsaugerbeutel".
 * T'den once gelen C ("filtresi yikanabilir supurge") ve T'den uzak C ("vacuum cleaner 25000pa washable
 * filter") ozelliktir. Global kural (`typeId: null`) yalniz `strong` yuzeyleri her yerde arar (0197).
 */
import type { RuleClass, RuleClause, RuleSurface, RuleType } from "./types.ts";

export const B = "(^|[^a-z0-9])";
export const E = "($|[^a-z0-9])";
const GAP1 = "[^a-z0-9]+([a-z0-9]+[^a-z0-9]+)?";
const GAP3 = "[^a-z0-9]+([a-z0-9]+[^a-z0-9]+){0,3}";

/** Uyumluluk isareti (C'den sonra). */
const POST_MARKERS =
  "(uyumlu[a-z]*|icin|for|compatible|fits?|fur|passend|kompatibel|replacement|yedek|ersatz|spare)";
/** On isaret (C'den once). */
const PRE_MARKERS = "(yedek|replacement|spare|ersatz[a-z]*|bos|empty|leer[a-z]*)";

/** Ingilizce uyumluluk hedefi: isaretten sonra en fazla uc belirtec icinde cihaz adi. */
const DEVICE_TARGET = `${B}(for|compatible[^a-z0-9]+with)[^a-z0-9]+([a-z0-9]+[^a-z0-9]+){0,3}(iphone[a-z]*|ipad[a-z]*|phone|phones|smartphone[a-z]*)${E}`;

/**
 * Karar 0297: harici sogutucu aramasinda DAHILI fan / yedek parca basligi ("cpu cooling fan for HP",
 * "blower fan laptop"). Harici bicim sozu (stand, cooling pad ...) tasiyan baslik eslesmez.
 */
export const INTERNAL_FAN_CLAUSE: RuleClause = {
  match: `${B}((cpu|gpu)[^a-z0-9]+(cooling[^a-z0-9]+)?(fan|cooler)[a-z]*|cooling[^a-z0-9]+fan[a-z]*|fan[^a-z0-9]+for|blower)${E}`,
  unless: `${B}(stand[a-z]*|cooling[^a-z0-9]+pad|cooler[^a-z0-9]+pad|cooler[^a-z0-9]+base)${E}`,
};
/**
 * Karar 0298: harici sogutucu aramasinda termal macun/ped, heatsink, bakir plaka, cikartma, sivi sogutma
 * ve masaustu bilgisayar basligi. Stant/ayak sozu tasiyan baslik eslesmez.
 */
export const COOLING_PART_CLAUSE: RuleClause = {
  match: `${B}(thermal[^a-z0-9]+(paste|grease|pad|compound|conductive)|termal[^a-z0-9]+(macun|ped)[a-z]*|heat[^a-z0-9]*sink[a-z]*|copper[^a-z0-9]+(sheet|tube|shim|plate)[a-z]*|sticker[a-z]*|decals?|water[^a-z0-9]+cool[a-z]*|sivi[^a-z0-9]+sogutma[a-z]*|(oyuncu|masaustu)[^a-z0-9]+bilgisayar[a-z]*)${E}`,
  unless: `${B}(stand[a-z]*|bracket)${E}`,
};
export const COOLING_PART_ATOMS = [
  "thermal",
  "termal",
  "heat",
  "heatsinks?",
  "copper",
  "stickers?",
  "decals?",
  "water",
  "sivi",
  "bilgisayar",
];

/**
 * Karar 0313 (ek): klavye aramasinda bilgisayar/laptop seti ("... Intel Core i5 ... Rgb Klavye"), muzik
 * klavyesi (piyano/org), klavye sehpasi ve USB hub. Sinif DEGIL, kod duzeyi kosul: sinif yuzeyleri kullanicinin
 * sorgusunda da aranir ("laptop 16gb ssd" aksesuar kipine donerdi); bu kelimeler yalniz baslikta aranir.
 * Yalniz tam belirtec yazimlari (on suzgec atomlari tam belirtec ister).
 */
export const KEYBOARD_NOISE_CLAUSE: RuleClause = {
  match: `${B}(intel[^a-z0-9]+(core|i[3579])|core[^a-z0-9]+i[3579]|ryzen|rtx|gtx|freedos|win1[01]|windows[^a-z0-9]+1[01]|ssd|nvme|(lp)?ddr[3-5]|all[^a-z0-9]+in[^a-z0-9]+one|aio|mini[^a-z0-9]+pc|piyano|piyanosu|piano|org|synthesizer|midi|(klavye|keyboard)[^a-z0-9]+(sehpa|sehpasi|stand|standi)|usb[^a-z0-9]+(hub|coklayici|cogaltici))${E}`,
};
/**
 * Karar 0314: mouse aramasinda bilgisayar/laptop seti ve evcil hayvan "fare" oyuncagi (es sesli sozcuk:
 * Turkcede fare = mouse ve kemirgen; sozluk "fare"yi mouse'a baglar). Ayni kod duzeyi kosul mantigi.
 */
export const MOUSE_NOISE_CLAUSE: RuleClause = {
  match: `${B}(intel[^a-z0-9]+(core|i[3579])|core[^a-z0-9]+i[3579]|ryzen|rtx|gtx|freedos|win1[01]|windows[^a-z0-9]+1[01]|ssd|nvme|(lp)?ddr[3-5]|all[^a-z0-9]+in[^a-z0-9]+one|aio|mini[^a-z0-9]+pc|kedi|kedinin|kopek|evcil|pet|cat|dog|hayvan|oyuncak|oyuncagi|oyuncaklari|mickey|minnie|ears|headband|hat|visor|teapot|teaware|teacups?|tea[^a-z0-9]+cups?|figure|doll|toy|costume|cartoon|sican|pasta|pastasi|oldurucu|zehir|hub|coklayici|cogaltici|mouse[^a-z0-9]+(switch|base)|charging[^a-z0-9]+base|anti[^a-z0-9]+slip[^a-z0-9]+tape|mouse[^a-z0-9]+(mover|jiggler|shaker))${E}`,
};
export const MOUSE_NOISE_ATOMS = [
  "intel",
  "core",
  "ryzen",
  "rtx",
  "gtx",
  "freedos",
  "win10",
  "win11",
  "windows",
  "ssd",
  "nvme",
  "ddr3",
  "ddr4",
  "ddr5",
  "lpddr3",
  "lpddr4",
  "lpddr5",
  "all",
  "aio",
  "mini",
  "kedi",
  "kedinin",
  "kopek",
  "evcil",
  "pet",
  "cat",
  "dog",
  "hayvan",
  "oyuncak",
  "oyuncagi",
  "oyuncaklari",
  "mickey",
  "minnie",
  "ears",
  "headband",
  "hat",
  "visor",
  "teapot",
  "teaware",
  "teacup",
  "teacups",
  "tea",
  "figure",
  "doll",
  "toy",
  "costume",
  "cartoon",
  "sican",
  "pasta",
  "pastasi",
  "oldurucu",
  "zehir",
  "hub",
  "coklayici",
  "cogaltici",
  "switch",
  "base",
  "charging",
];

/**
 * Karar 0315: powerbank aramasinda "ozellik" olarak powerbank gecen urunler (kulaklik/saat/router),
 * DIY hucre kutusu ("for Power Bank", 21700/18650) ve fan/ocak/maca gibi baska urunler.
 */
export const POWERBANK_NOISE_CLAUSE: RuleClause = {
  match: `${B}((power[^a-z0-9]*bank)[^a-z0-9]+(ozellikli|function|features?|enclosure|case)|for[^a-z0-9]+power[^a-z0-9]*bank|21700|18650|26650|raspberry|arduino|cooling[^a-z0-9]+fan|stove|straightener|headlight|router|warmer|generator|torch|lamp|bicycle|hand[^a-z0-9]+crank)${E}`,
};
export const POWERBANK_NOISE_ATOMS = [
  "ozellikli",
  "function",
  "feature",
  "features",
  "enclosure",
  "case",
  "for",
  "21700",
  "18650",
  "26650",
  "raspberry",
  "arduino",
  "cooling",
  "stove",
  "straightener",
  "headlight",
  "router",
];

/**
 * Karar 0315: robot supurge/supurge aramasinda yedek parca (ana firca, teker, fan motoru, sensor seti,
 * batarya...). Parca adi basligin SON uc kelimesinde ise: "Mi Robot Vacuum S10t Ana Firca" parcadir,
 * "... Lidar Tarama Akilli Supurge" degil. Tur sozu basliktaki model adinda gectigi icin konumsal sinif
 * kurallari bunu yakalamaz.
 */
export const VACUUM_PART_CLAUSE: RuleClause = {
  match: `${B}(ana[^a-z0-9]+firca[a-z]*|firca[^a-z0-9]+(kapagi|yuvasi)|(on|arka)[^a-z0-9]+teker[a-z]*|fan[^a-z0-9]+motoru|(mop[^a-z0-9]+)?paspas[^a-z0-9]+tutucu|mop[^a-z0-9]+(pad|bezi)|lds[^a-z0-9]+sensor|sensor[^a-z0-9]+seti|batarya[a-z]*|yedek[^a-z0-9]+parca[a-z]*|toz[^a-z0-9]+haznesi|(hepa[^a-z0-9]+)?filtre[a-z]*)([^a-z0-9]+[a-z0-9]+){0,2}[^a-z0-9]*$`,
};
export const VACUUM_PART_ATOMS = [
  "ana",
  "firca",
  "kapagi",
  "yuvasi",
  "on",
  "arka",
  "teker",
  "fan",
  "motoru",
  "paspas",
  "tutucu",
  "mop",
  "pad",
  "bezi",
  "lds",
  "sensor",
  "seti",
  "batarya",
  "bataryasi",
  "yedek",
  "parca",
];

/**
 * Karar 0315: kullanici urun adini yazdiysa ("kulaklik", "mouse"), asil adinda ("with" / "+" /
 * "hediyeli" oncesi) o ad gecmeyen baslik ana urun degildir ("Telefon (Kulaklik Hediyeli)",
 * "Playmat with ... Keyboard Mat"). Eleme degil kademe. Yalniz secilmis cevre birimi turlerinde.
 */
export function headRequiredClause(type: RuleType): { clause: RuleClause; atoms: string[] } | null {
  const atoms = typeAtoms(type);
  const t = group(atoms);
  return t === null ? null : { clause: { match: "^", unless: `${B}${t}${E}` }, atoms };
}

/** Karar 0315: kulaklik aramasinda "Kulaklik Cikisli" canta/bodybag (cihaz ozelligi olarak gecer). */
export const HEADPHONE_NOISE_CLAUSE: RuleClause = {
  match: `${B}(canta[a-z]*|bodybag|cuzdan[a-z]*|kulaklik[^a-z0-9]+cikisli)${E}`,
};
export const HEADPHONE_NOISE_ATOMS = [
  "canta",
  "cantasi",
  "bodybag",
  "cuzdan",
  "cuzdani",
  "kulaklik",
  "cikisli",
];

export const KEYBOARD_NOISE_ATOMS = [
  "intel",
  "core",
  "ryzen",
  "rtx",
  "gtx",
  "freedos",
  "win10",
  "win11",
  "windows",
  "ssd",
  "nvme",
  "ddr3",
  "ddr4",
  "ddr5",
  "lpddr3",
  "lpddr4",
  "lpddr5",
  "all",
  "aio",
  "mini",
  "piyano",
  "piyanosu",
  "piano",
  "org",
  "synthesizer",
  "midi",
  "sehpa",
  "sehpasi",
  "stand",
  "standi",
  "hub",
  "coklayici",
  "cogaltici",
];

/** On suzgec atomlari (`INTERNAL_FAN_CLAUSE` yalniz bunlardan birini tasiyan baslikta uyabilir). */
export const INTERNAL_FAN_ATOMS = ["cpu", "gpu", "cooling", "fan", "blower"];

/** Gecerli katlanmis yuzey: harf/rakam kelimeleri, tek bosluk; DE icin a-umlaut ve eszett. */
/**
 * Telefonun yalniz parca/tamir ifadesi tasiyan siniflari: model nitelemesi ("iphone 11 pro max sarj soketi")
 * ya da "for iphone ... repair tools" arada olsa da yakalanir. "case"/"battery" DAHIL DEGIL: telefon
 * basliginda ozelliktir ("iPhone 13 Pro Max Pil Sagligi").
 */
const MODEL_GAP_CLASSES = new Set([
  "screen_part",
  "back_cover",
  "charge_port",
  "sim_tray",
  "speaker_part",
  "internal_flex",
  "repair_tool",
  "camera_protector",
]);
/**
 * Tur sozu tasimayan telefon model adlari ("galaxy s24", "redmi note 13", "pixel 8"). Hem sorguda tur
 * tespiti hem baslikta tur kaniti icindir. Tablet/saat/kulaklik adlari ("galaxy tab s9", "pixel watch",
 * "redmi buds") bicime uymaz.
 */
export const PHONE_MODEL_ATOMS = [
  "galaxy[^a-z0-9]+(s[0-9]{2}|a[0-9]{2}|m[0-9]{2}|note[^a-z0-9]*[0-9]{1,2}|z[^a-z0-9]+(fold|flip))[a-z]?",
  "redmi[^a-z0-9]+(note[^a-z0-9]*)?[0-9]{1,2}[a-z]?",
  "pixel[^a-z0-9]+[0-9]{1,2}a?",
];

const MODEL_WORDS =
  "([^a-z0-9]+(pro|max|plus|mini|ultra|lite|se|xs|xr|x|[a-z]?[0-9]{1,2}[a-z]?)){1,4}";
const GAP12 = "[^a-z0-9]+([a-z0-9]+[^a-z0-9]+){0,12}";
const GAP8 = "[^a-z0-9]+([a-z0-9]+[^a-z0-9]+){0,8}";

/**
 * Karar 0295: basligin SONUNDA sinif sozunden sonra yalniz ozellik belirteci (olcu+birim, renk, adet) kalir:
 * "... mini tripod 28cm siyah". Cihaz sozu ("telefon") baslikta olsa da sinif sozu urunun kendi adidir;
 * cihaz uyumluluk hedefidir. Bos sayi ("band 8") ozellik DEGILDIR: model numarasi sinifi ana urun birakir.
 */
const TAIL_SPEC =
  "([^a-z0-9]+([0-9]+[^a-z0-9]*(cm|mm|m|gb|tb|mah|w|lt|ml|kg|gr|adet|pcs|li|lu)|siyah|beyaz|gri|mavi|kirmizi|yesil|sari|pembe|mor|turuncu|kahverengi|lacivert|bordo|seffaf|gumus|altin|black|white|grey|gray|blue|red|green|pink|silver|gold|adet|set|seti|paket|pcs|piece|pieces))*";
/** Uyumluluk hedefi Turkce: "iphone 15 serisi ile uyumlu ... tripod", "iphone 15 icin ... stand". */
const TR_COMPAT = "(uyumlu[a-z]*|icin)";
/** Cihaz uyumluluk hedefi kanitlari yalniz bu turlerde (cihaz adi aksesuar basliginda yaygin). */
const DEVICE_TARGET_TYPES = new Set(["phone", "tablet"]);
/**
 * Cihazdan ayri satilan urun siniflari. Telefon ozelligi de olabilen sozler (kamera, batarya, ekran)
 * BURADA DEGIL: "... 4.5G uyumlu cift kamera" telefondur.
 */
const EXTERNAL_CLASSES = new Set(["case", "holder", "stand", "tripod", "bag", "camera_mount"]);
const TAIL_CLASSES = new Set(["holder", "stand", "tripod", "bag", "camera_mount"]);

/** Laptop'ta yalniz belirgin parca/cevre birimi siniflari tur'den once ve `for` ile de aranir. */
const LAPTOP_PART_CLASSES = new Set(["laptop_part", "desk_pad", "peripheral"]);

export const SURFACE_TEXT = /^[a-z0-9äß]+( [a-z0-9äß]+){0,3}$/;

function escapeWord(word: string): string {
  if (!/^[a-z0-9äß]+$/.test(word)) throw new Error(`gecersiz yuzey kelimesi: ${word}`);
  return word;
}

/** Tek yuzeyin govdesi (sinirsiz). */
export function surfaceAtom(surface: Pick<RuleSurface, "text" | "match">): string {
  if (!SURFACE_TEXT.test(surface.text)) throw new Error(`gecersiz yuzey: ${surface.text}`);
  const words = surface.text.split(" ").map(escapeWord);
  const last = words.pop() as string;
  const tail =
    surface.match === "stem"
      ? `${last}[a-z]*`
      : surface.match === "suffix"
        ? `[a-z]*${last}`
        : last;
  return [...words, tail].join("[^a-z0-9]+");
}

export function group(atoms: readonly string[]): string | null {
  const unique = [...new Set(atoms)];
  return unique.length === 0 ? null : `(${unique.join("|")})`;
}

export function classAtoms(cls: RuleClass, includeWeak: boolean): string[] {
  return cls.surfaces
    .filter((s) => includeWeak || s.strength === "strong")
    .map((s) => surfaceAtom(s));
}

export function typeAtoms(type: RuleType): string[] {
  return type.surfaces.map((s) => surfaceAtom(s));
}

/** Global kural: sinifin guclu yuzeyi asil adin herhangi bir yerinde. */
export function globalClauses(cls: RuleClass): RuleClause[] {
  const c = group(classAtoms(cls, false));
  if (c === null) return [];
  const clauses: RuleClause[] = [{ match: `${B}${c}${E}` }];
  // Karar 0295: "for Apple iPhone 15 ..." / "compatible with iPad": sinif sozu olmasa da cihaz uyumluluk
  // hedefidir, urun baska bir seydir.
  if (cls.id === "accessory") clauses.push({ match: DEVICE_TARGET });
  return clauses;
}

/** Sinifin her yuzeyi (olumsuzlanan sinifin kesin elemesi). */
export function anyClassClauses(cls: RuleClass): RuleClause[] {
  const c = group(classAtoms(cls, true));
  return c === null ? [] : [{ match: `${B}${c}${E}` }];
}

/** Karar 0313/0314: sinif sozunun basliktaki konumuna bakilmayan turler (cevre birimleri). */
const PERIPHERAL_TYPE_IDS: ReadonlySet<string> = new Set(["keyboard", "mouse"]);

/** Kosulun kanit turu: urun rolu toplu isi (sorgusuz) yalniz konumsal kanitlari kullanir. */
export type ClauseTag =
  | "type_adjacent"
  | "post_marker"
  | "pre_marker"
  | "no_type"
  | "compound"
  | "model_gap"
  | "for_type"
  | "compat_type"
  | "tail";

export interface TaggedClause extends RuleClause {
  tag: ClauseTag;
}

/** Tur bagli kural: konumsal kosullar (dosya basi aciklamasi), kanit turuyle. */
export function typedClausesTagged(cls: RuleClass, type: RuleType): TaggedClause[] {
  const c = group(classAtoms(cls, true));
  const t = group(
    type.id === "phone" ? [...typeAtoms(type), ...PHONE_MODEL_ATOMS] : typeAtoms(type),
  );
  if (c === null || t === null) return [];
  // Karar 0313: klavye turunde bu siniflarin hicbiri klavye olamaz ve tur sozu baslikta ODUNC gecer
  // ("Mouse Pad ... Keyboard Mat"); konumsal kanit aranmaz, sinif sozu basta bir yerde gecmesi yeter.
  // "no_type" etiketi urun rolu toplu isine (sorgusuz) gitmez: toplu is davranisi degismez.
  if (PERIPHERAL_TYPE_IDS.has(type.id)) return [{ tag: "no_type", match: `${B}${c}${E}` }];
  const clauses: TaggedClause[] = [
    { tag: "type_adjacent", match: `${B}${t}${GAP1}${c}${E}` },
    { tag: "post_marker", match: `${B}${c}${GAP3}${POST_MARKERS}${E}` },
    { tag: "pre_marker", match: `${B}${PRE_MARKERS}${GAP1}${c}${E}` },
    { tag: "no_type", match: `${B}${c}${E}`, unless: `${B}${t}${E}` },
  ];
  if (DEVICE_TARGET_TYPES.has(type.id)) {
    if (MODEL_GAP_CLASSES.has(cls.id)) {
      clauses.push({ tag: "model_gap", match: `${B}${t}${MODEL_WORDS}[^a-z0-9]+${c}${E}` });
    }
    // Karar 0295: "X for iPhone 15" / "iPhone 15 serisi ile uyumlu X": cihaz uyumluluk HEDEFIDIR, urun degil.
    // Tum siniflar icin gecerli (ozellik olarak "for" + cihaz gecen telefon basligi yoktur).
    clauses.push(
      { tag: "for_type", match: `${B}for[^a-z0-9]+${t}${GAP8}${c}${E}` },
      { tag: "for_type", match: `${B}${c}${GAP12}for[^a-z0-9]+${t}${E}` },
    );
    if (EXTERNAL_CLASSES.has(cls.id)) {
      clauses.push({ tag: "compat_type", match: `${B}${t}${GAP8}${TR_COMPAT}${GAP3}${c}${E}` });
    }
  }
  if (DEVICE_TARGET_TYPES.has(type.id) && TAIL_CLASSES.has(cls.id)) {
    clauses.push({ tag: "tail", match: `${B}${c}${TAIL_SPEC}[^a-z0-9]*$` });
  }
  if (type.id === "laptop" && LAPTOP_PART_CLASSES.has(cls.id)) {
    // Parca/cevre birimi sozu tur'den ONCE de gelir ("cooling fan laptop heat skin") ve uyumluluk hedefi olarak
    // "for ... laptop" biciminde aranir; "laptop" burada urun degil parcanin niteleyicisidir.
    clauses.push(
      { tag: "type_adjacent", match: `${B}${c}${GAP1}${t}${E}` },
      { tag: "for_type", match: `${B}for[^a-z0-9]+${t}${GAP8}${c}${E}` },
      // Uyumluluk hedefinde model adlari tur'un onunde olabilir: "... for thinkpad p14s gen 3 laptop".
      { tag: "for_type", match: `${B}${c}${GAP12}for${GAP8}${t}${E}` },
    );
  }
  const suffixes = cls.surfaces.filter((s) => s.match === "suffix" && !s.text.includes(" "));
  const stems = type.surfaces.filter((s) => s.match === "stem" && !s.text.includes(" "));
  if (suffixes.length > 0 && stems.length > 0) {
    const ts = group(stems.map((s) => escapeWord(s.text)));
    const cs = group(suffixes.map((s) => escapeWord(s.text)));
    clauses.push({ tag: "compound", match: `${B}${ts}[a-z]*${cs}${E}` });
  }
  return clauses;
}

export function typedClauses(cls: RuleClass, type: RuleType): RuleClause[] {
  return typedClausesTagged(cls, type).map(({ match, unless }) =>
    unless === undefined ? { match } : { match, unless },
  );
}

/**
 * Ayni `unless`'i paylasan kosullar tek alternasyonda birlesir: SQL'de davranis basina en fazla iki regex
 * denetimi (kosulsuz + `unless`li), satir basina sabit maliyet.
 */
export function mergeClauses(clauses: readonly RuleClause[]): RuleClause[] {
  const byUnless = new Map<string, string[]>();
  for (const clause of clauses) {
    const key = clause.unless ?? "";
    const list = byUnless.get(key) ?? [];
    if (!list.includes(clause.match)) list.push(clause.match);
    byUnless.set(key, list);
  }
  return [...byUnless.entries()].map(([unless, matches]) => {
    const match =
      matches.length === 1 ? (matches[0] as string) : matches.map((m) => `(${m})`).join("|");
    return unless === "" ? { match } : { match, unless };
  });
}
