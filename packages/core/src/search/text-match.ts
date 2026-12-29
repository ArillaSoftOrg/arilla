/**
 * Metin aramasinda aday kapisi ve alaka (docs/decisions/0029).
 *
 * Eski davranis: `similarity(p.title, sorgu)` yalnizca SIRALAMADA kullaniliyor,
 * WHERE'de hicbir alaka kosulu yoktu — aktif teklifi olan her urun 24'luk
 * listeyi dolduruyordu. Katalogda karsiligi olmayan "yoga mati" 24 alakasiz
 * sonuc donduruyordu. Ustelik tum-baslik benzerligi kisa basliklari
 * odullendiriyordu ("hali" -> "Cift Halkali Kemer").
 *
 * Yeni kural, token duzeyinde:
 *
 * - Sorgu ve urun metni ayni sekilde katlanir: Turkce kucuk harf + ASCII
 *   (ı->i, ş->s ...). "hali" ile "halı" ayni sorgudur (ASCII klavye).
 * - Urun metni = baslik + marka + renk. Marka sorgulari ("grohe") ve
 *   basligina yazilmamis renkler (Shopify renk bolmesi, 0024) bulunur.
 *   Kategori adi BILEREK yok: kategori ipucu kaba (0027) ve yanlis pozitif
 *   uretir.
 * - Her token icin `strict_word_similarity` (kelime sinirli en iyi parca):
 *   "hali" "halkali"nin icinde gecse bile kelime olarak eslesmez.
 * - Turkce isim tamlamasinda bas isim sondadir ("kadin omuz CANTASI",
 *   "telefon KILIFI"). Son token her zaman eslesmeli; 1-2 tokenli sorguda
 *   tum tokenlar, 3+ tokenli sorguda en fazla bir niteleyici eksik olabilir.
 *
 * Esik tek bir sihirli sayi degil, olculmus bir secim:
 * `packages/core/src/search/eval/` degerlendirme seti ile ayarlandi.
 */

import type { Database } from "@arilla/db";
import { type SQL, sql } from "drizzle-orm";
import { productHasVerifiableOfferSql } from "../offers/freshness.ts";
import { colorSurfaces } from "./colors.ts";
import type { LexiconEntry } from "./lexicon.ts";
import { foldTurkish } from "./normalize.ts";
import { isModelDetail } from "./query-shape.ts";
import { BUILTIN_RULE_SNAPSHOT } from "./rules/builtin.ts";
import { headTypeToken, purposeStem } from "./semantic/product-type.ts";

/**
 * Token eslesme esigi (strict_word_similarity). 0.5, Turkce ek ve unsuz
 * yumusamasini ("koltugu" ~ "koltuk" = 0.50, "cantasi" ~ "canta") kabul edip
 * alt-dize tuzaklarini ("hali" ~ "halkali" < 0.4) reddeden en dusuk deger.
 */
export const TOKEN_MATCH_THRESHOLD = 0.5;

/** Asiri uzun sorgu metni SQL'i sisirmesin. */
export const MAX_QUERY_TOKENS = 8;

const ASCII_FOLD: Record<string, string> = {
  ı: "i",
  ş: "s",
  ç: "c",
  ğ: "g",
  ö: "o",
  ü: "u",
  â: "a",
  î: "i",
  û: "u",
};

/** Sorgu tarafi katlama; SQL tarafindaki `foldedDocumentExpr` ile ayni kural. */
export function foldForMatch(text: string): string {
  return foldTurkish(text).replace(/[ışçğöüâîû]/g, (ch) => ASCII_FOLD[ch] ?? ch);
}

/**
 * Eslesme icin anlamli tokenlar: katlanmis, harf/rakam disi temizlenmis,
 * tek karakterliler atilmis, tekrarsiz, sirasi korunmus (bas isim sonda).
 */
export function matchTokens(text: string | undefined): string[] {
  if (!text) return [];
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const raw of foldForMatch(text).split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 2 || seen.has(raw)) continue;
    seen.add(raw);
    tokens.push(raw);
  }
  return tokens.slice(-MAX_QUERY_TOKENS);
}

/**
 * Metin slotlari: her token bir slot; `synonym` sozluk yuzeyi (tek ya da cok
 * kelimeli) eslesen tokenlar TEK slota toplanir ve alternatifleri ayni
 * `normalized` degerini paylasan tum yuzeylerdir. "kablosuz mouse" ->
 * [["kablosuz","wireless"],["mouse"]]; "spor ayakkabi" -> tek slot.
 * En uzun eslesme once; slot sirasi sorgu sirasidir (bas isim sonda kalir).
 */
/**
 * Karar 0297: son kelimesi ayni grupta tek basina duran ve dusen kelimesi BASKA bir grubun terimi olan
 * ifade ("laptop sogutucu" -> sogutucu, "telefon tutucu") tek slota indirilmez: dusen kelime zorunlu
 * kosuldur. "cep telefonu", "eau de parfum" (dusen kelimenin ayri anlami yok) tek slot kalir.
 * Istisna: es sesli ("batarya musluk"taki batarya pil degil) ve dusen kelimeyi basliklarin tasimadigi
 * yerlesik ad ("oyun kolu": "DualSense joystick" basliginda "oyun" yok).
 */
const KEEP_COLLAPSED: ReadonlySet<string> = new Set(["batarya musluk", "oyun kolu"]);

/**
 * Yalniz NITELEYICI konumunda (ardindan kelime geliyorsa) gecerli karsiliklar: "notebook sogutucu" laptop
 * demektir, tek basina "notebook" (defter) degil. Sozluk baglamsiz oldugundan burada durur.
 */
const MODIFIER_ALIASES: readonly (readonly string[])[] = [["laptop", "notebook", "dizustu"]];

/** Ekran olcu birimi: basliklar "55''", "55 inch", "140 Ekran" diye yazar; sayidan sonra zorunlu degildir. */
export const SCREEN_UNITS: ReadonlySet<string> = new Set(["inc", "inch"]);

function dropImpliedUnits(tokens: readonly string[]): string[] {
  return tokens.filter(
    (token, i) => !(SCREEN_UNITS.has(token) && /^\d+$/.test(tokens[i - 1] ?? "")),
  );
}

export function buildTextSlots(text: string, entries: readonly LexiconEntry[]): string[][] {
  const tokens = dropImpliedUnits(matchTokens(text));
  if (tokens.length === 0) return [];

  const groups = new Map<string, string[]>();
  const surfaces: { words: string[]; group: string }[] = [];
  for (const entry of entries) {
    if (entry.kind !== "synonym") continue;
    const words = matchTokens(entry.surface);
    if (words.length === 0) continue;
    const alternatives = groups.get(entry.normalized) ?? [];
    alternatives.push(words.join(" "));
    groups.set(entry.normalized, alternatives);
    surfaces.push({ words, group: entry.normalized });
  }
  surfaces.sort((a, b) => b.words.length - a.words.length);
  const losesModifier = ({ words, group }: { words: string[]; group: string }): boolean => {
    if (words.length < 2 || KEEP_COLLAPSED.has(words.join(" "))) return false;
    const head = words[words.length - 1] as string;
    const modifier = words.slice(0, -1).join(" ");
    return (
      (groups.get(group)?.includes(head) ?? false) &&
      surfaces.some((other) => other.group !== group && other.words.join(" ") === modifier)
    );
  };
  const usable = surfaces.filter((surface) => !losesModifier(surface));

  const slots: string[][] = [];
  let index = 0;
  while (index < tokens.length) {
    const hit = usable.find((surface) =>
      surface.words.every((word, offset) => tokens[index + offset] === word),
    );
    if (hit) {
      const phrase = hit.words.join(" ");
      const alternatives = groups.get(hit.group) ?? [];
      slots.push([phrase, ...alternatives.filter((alt) => alt !== phrase)]);
      index += hit.words.length;
    } else {
      // Karar 0351: renk sozlukte yoktur; ortak renk tablosu ayni slotu iki dilde karsilar ("gri" ~ "grey").
      // Sozlukte olmayan "kabanlık kumaş": niteleyicideki amac eki cozulur ("coat fabric" de karsilar).
      const token = tokens[index] as string;
      const stem = index < tokens.length - 1 ? purposeStem(token) : null;
      const purpose = surfaces.find(({ words }) => words.length === 1 && words[0] === stem);
      const same = [...colorSurfaces(token), ...(purpose ? (groups.get(purpose.group) ?? []) : [])];
      slots.push([token, ...new Set(same.filter((surface) => surface !== token))]);
      index += 1;
    }
  }
  const nouns = new Set(surfaces.flatMap(({ words }) => (words.length === 1 ? words : [])));
  return headTypeFirst(withModifierAliases(slots, tokens), text, (word) =>
    isCompoundHead(word, nouns),
  );
}

/** Yerlesik kural setindeki aksesuar ve parca adlari (katlanmis tek kelime). */
const ATTACHMENT_NOUNS: ReadonlySet<string> = new Set(
  BUILTIN_RULE_SNAPSHOT.classes
    .filter((c) => c.kind === "accessory" || c.kind === "part")
    .flatMap((c) => c.surfaces.map((surface) => surface.text))
    .filter((word) => !word.includes(" ")),
);

/**
 * Turden sonra gelen kelime kendisi bir urun adiysa tamlamanin bas ismi odur: "laptop sogutucu"
 * (aksesuar adi) ya da "laptop fani" (sozlukteki "fan" + iyelik eki). Niteleyici ("hafif") degildir.
 */
export function isCompoundHead(word: string, nouns: ReadonlySet<string> = new Set()): boolean {
  if (ATTACHMENT_NOUNS.has(word)) return true;
  // "fani" -> "fan", "kumasi" -> "kumas" (ek "i") ya da "ortusu" -> "ortu" (ek "su").
  return [/^(.{3,})[iu]$/, /^(.{3,})s[iu]$/].some((pattern) => {
    const stem = pattern.exec(word)?.[1];
    return stem !== undefined && (ATTACHMENT_NOUNS.has(stem) || nouns.has(stem));
  });
}

/** Niteleyici slotlara (son belirtec degilse) baglamsal karsiliklari ekler. */
function withModifierAliases(slots: string[][], tokens: readonly string[]): string[][] {
  const last = tokens[tokens.length - 1];
  return slots.map((slot) => {
    const words = (slot[0] ?? "").split(" ");
    if (words.includes(last as string)) return slot;
    const group = MODIFIER_ALIASES.find((alias) => alias.some((w) => slot.includes(w)));
    return group ? [...slot, ...group.filter((w) => !slot.includes(w))] : slot;
  });
}

/**
 * Bas isim sonda kuralinin istisnasi (karar 0214): sorgunun urun turu (`product-type.ts`) son kelime
 * degilse ("dikey supurge hafif") o slot sona alinir. Kapi ve aday dallari SON slotu bas isim sayar;
 * "hafif" bas isim sayilinca kremler ve direnc bantlari gelir, supurge urunleri gelmez. Tur bilinmiyorsa
 * ya da zaten sondaysa slotlar aynen kalir; diger slotlarin goreli sirasi korunur.
 */
export function headTypeFirst(
  slots: string[][],
  text: string,
  compoundHead: (word: string) => boolean = (word) => isCompoundHead(word),
): string[][] {
  if (slots.length < 2) return slots;
  const token = headTypeToken(text);
  if (token === null) return slots;
  const at = slots.findIndex((slot) => (slot[0] ?? "").split(" ").includes(token));
  if (at === -1 || at === slots.length - 1) return slots;
  // "iphone 17 pro max": tur ("iphone") sonda model ayrintisi (sayi, surum eki) tasir; o sorgularda
  // son belirtec gercekten kapinin bas ismidir ve gevsetme sagdan birakir. Yalniz niteleyici kelimeler
  // izliyorsa tasinir.
  const trailing = slots.slice(at + 1).flatMap((slot) => (slot[0] ?? "").split(" "));
  if (trailing.some(isModelDetail) || trailing.some(compoundHead)) return slots;
  return [...slots.slice(0, at), ...slots.slice(at + 1), slots[at] as string[]];
}

/** Bas isim haric kac slot eksik olabilir. */
export function allowedMisses(slotCount: number): number {
  return slotCount >= 3 ? 1 : 0;
}

const FOLD_FROM = "ıİIŞşÇçĞğÖöÜüÂâÎîÛû";
const FOLD_TO = "iiissccggoouuaaiiuu";

/**
 * Katlanmis metin. `translate` once, `lower` sonra: "I" -> "i" (Turkce'de
 * "ı" olurdu ama sorgu tarafi da "ı"yi "i"ye katliyor). Sabitler SQL'e
 * parametre olarak DEGIL, metin olarak gomulur: bolum indeksleri
 * (`product_title_fold_try_trgm`, `_foreign_trgm`; migration 0083) ayni ifadeyi
 * bekler, parametreli ifade eslesmez.
 */
function foldExpr(value: SQL): SQL {
  return sql`lower(translate(${value}, ${sql.raw(`'${FOLD_FROM}'`)}, ${sql.raw(`'${FOLD_TO}'`)}))`;
}

/**
 * Aynı katlama, başka metin kolonları için (yönetim kullanıcı araması: ad ve
 * e-posta). Sorgu tarafı `foldForMatch` ile katlanır.
 */
export function foldedTextExpr(value: SQL): SQL {
  return foldExpr(value);
}

/** Bolum indekslerinin (`product_title_fold_try_trgm`, `_foreign_trgm`) ifadesi. */
export function foldedTitleExpr(title: SQL): SQL {
  return foldExpr(title);
}

/**
 * Baslik + marka + renk + ANA kategori adi, katlanmis. Renkteki tire bosluga
 * cevrilir. Ana kategori ("Anne / Bebek", "Elektronik") kitle/bolum
 * kelimelerini karsilar: "bebek battaniyesi" basliginda "bebek" gecmeyen
 * muslin battaniyeyi bulur. Alt kategori BILEREK yok: bootstrap ipuclari
 * kaba (Derimod cantalari moda/ayakkabi altinda, 0027).
 */
export function foldedDocumentExpr(
  title: SQL,
  brandName: SQL,
  color: SQL,
  rootCategoryName: SQL,
): SQL {
  return foldExpr(
    sql`concat_ws(' ', ${title}, ${brandName}, replace(COALESCE(${color}, ''), '-', ' '), ${rootCategoryName})`,
  );
}

/** Urunun ana kategorisi: `category.path`in ilk parcasi. */
export function rootCategoryJoin(categoryPath: SQL): SQL {
  return sql`LEFT JOIN category rc ON rc.path = split_part(${categoryPath}, '/', 1)`;
}

/**
 * Aday kumesinin dal basina ust siniri (karar 0129). Milyonluk katalogda yaygin
 * bir bas isim ("kilif", "case") yuz binlerce urunle eslesir; kapi, skor ve
 * gorsel tekillestirmesi bunlarin hepsinde kosarsa sorgu saniyeler surer. Dal
 * bu kadar urunle durur; toplam o zaman alt sinirdir (`cand_meta.capped`).
 */
export const CANDIDATE_LIMIT = 1000;

/** Yaklasik arama tum kelime/bolum dallari icin bu butceyi paylasir. */
export const FUZZY_CANDIDATE_LIMIT = 96;

/** Dagitilmis (`crossAnd`) dal basina aday penceresinin tabani. */
const MIN_CROSS_CAP = 100;

/** "Bir eksik" dallarinin paylasimli sinirinin tabani. */
const MIN_BRANCH_LIMIT = 200;

/** Aday dalina itilen urun kolonu filtreleri (`buildFilterClause` ile ayni kosullar). */
export interface CandidateFilters {
  category_path?: string | undefined;
  color?: string[] | undefined;
  brand_include?: string[] | undefined;
  brand_exclude?: string[] | undefined;
}

/**
 * Aday dalinin baslik eslesmesinde kelime koku: kelimenin basi, sonundan en fazla
 * iki harf atilmis (en az 4 harf kalir). Turkce ek ve unsuz yumusamasi kokun
 * arkasina gelir: "cantasi" -> "canta" ("canta", "cantasi"), "koltuk" -> "kolt"
 * ("koltugu"), "kulaklik" -> "kulakl". 4 harf ve kisasi oldugu gibi kalir.
 */
export function candidateStem(word: string): string {
  return word.length <= 4 ? word : word.slice(0, Math.max(4, word.length - 2));
}

/** Bulanik adayda `<<%` kullanilan en kisa kelime (harf) ve en fazla kac kelime. */
const FUZZY_MIN_LENGTH = 5;
const FUZZY_MAX_WORDS = 3;

const REGEX_SPECIAL = /[\\^$.|?*+()[\]{}]/g;

/**
 * Bir alternatifin aday dali regex'i: her kelimenin koku KELIME BASINDA (`\m`),
 * cok kelimeli alternatifte kelimeler arka arkaya; kokten sonra kelimenin kalani
 * (`\w*`) serbesttir ("akıllı saat" -> `\makil\w*\s+saat`: "akilli saat"). Trigram GIN regex'ten tum
 * trigramlari (VE) cikarir; `<<%` ise kisa kelimede (" ca", "ta ") yaygin trigramlarla
 * kayipli aday alir ve hepsini yeniden denetler (olculdu, karar 0129: 3,77M urunde
 * "canta" icin `<<%` 19 sn, `~ '\mcant'` 7 ms). Nihai kabul yine metin kapisidir.
 */
export function candidatePattern(alternative: string): string | null {
  const words = alternative.split(/\s+/).filter((word) => word.length > 0);
  // 1-2 harfli kelime ("tv", "4k") trigram uretmez: regex indeksi kullanamaz.
  if (words.length === 0 || words.some((word) => word.length < 3)) return null;
  const stems = words.map((word) => candidateStem(word).replace(REGEX_SPECIAL, "\\$&"));
  return `\\m${stems.join("\\w*\\s+")}`;
}

/**
 * Aday dalinin baslik kosullari: birbirini kapsayan alternatifler tek kosula iner.
 * `\mkulakl` ("kulaklik") `\mkulakli` ("kulakligi") ve `\mkulakl`i zaten kapsar; ek
 * kosul ayni satirlari bir daha arar (esanlamlilarla bir slot 9 alternatife cikiyordu,
 * olculdu). 1-2 harfli kelime `<<%` kosulu olarak kalir.
 */
export function retrievalArms(slot: readonly string[]): { pattern: string | null; alt: string }[] {
  const arms = slot.map((alt) => ({ alt, pattern: candidatePattern(alt) }));
  const kept: { pattern: string | null; alt: string }[] = [];
  for (const arm of [...arms].sort((a, b) => (a.pattern?.length ?? 0) - (b.pattern?.length ?? 0))) {
    if (arm.pattern === null) {
      if (!kept.some((k) => k.pattern === null && k.alt === arm.alt)) kept.push(arm);
      continue;
    }
    const pattern = arm.pattern;
    if (!kept.some((k) => k.pattern !== null && pattern.startsWith(k.pattern))) kept.push(arm);
  }
  return kept;
}

/**
 * Kapinin alternatifleri: bir alternatifin 1-2 harf ekli bicimi ("earphones",
 * "kilifi", "cantasi") ayni slotta kisa bicimi varken atilir. Kisa bicimin ekli
 * kelimeye benzerligi esigin ustunde kalir (or. "kilif"/"kilifi" 0,62), slotun kabul
 * karari degismez; her aday satirinda bir benzerlik hesabi eksilir.
 */
export function gateAlternatives(slot: readonly string[]): string[] {
  const sorted = [...slot].sort((a, b) => a.length - b.length);
  const kept: string[] = [];
  for (const alt of sorted) {
    const covered = kept.some(
      (k) =>
        !/\s/.test(k) &&
        !/\s/.test(alt) &&
        k.length >= 4 &&
        alt.startsWith(k) &&
        alt.length - k.length <= 2,
    );
    if (!covered) kept.push(alt);
  }
  // Slot sirasi korunur (ilk alternatif sorgudaki bicimdir).
  return slot.filter((alt) => kept.includes(alt));
}

/** Bir slotun eslestigi marka ve ana kategori (alt kategorileriyle) kimlikleri. */
export interface SlotLookup {
  brandIds: number[];
  categoryIds: number[];
  /**
   * Yalniz markalar eslesti ve her markanin urun sayisi `SMALL_BRAND_ROWS` ya da altinda. Marka
   * kisitli dalda diger slotun basligi o zaman indeks disi suzulur (bkz. `slotTitleMatch`).
   */
  smallBrands?: boolean;
}

/** Marka urun sayisi bu sinira kadar sayilir; ustu "buyuk marka" (trigram+marka kesisimi daha iyi). */
export const SMALL_BRAND_ROWS = 2000;

/**
 * Slot basina marka/kategori eslesmeleri, aramadan ONCE ayri ve kucuk bir sorguyla
 * (karar 0131). Kimlikler aday sorgusuna sabit olarak gomulur: eslesmesi olmayan slot
 * icin dal hic uretilmez, olanlarda planlayici gercek dizi boyutunu gorup marka
 * indeksini kullanir. Alt sorgu olarak kaldiginda planlayici diziyi bilmiyor, bos
 * olsa bile basligin bitmap'iyle gidip satir suzuyordu (olculdu: 1,7 sn, 0 sonuc).
 */
export async function resolveSlotLookups(
  db: Database,
  slots: readonly string[][],
  /** Ayni ifadede ek SQL (or. `withCandidatePlan`in plan ayari); tek gidis-donus. */
  alongside: SQL | null = null,
): Promise<SlotLookup[]> {
  const lookups: SlotLookup[] = slots.map(() => ({ brandIds: [], categoryIds: [] }));
  if (slots.length === 0) {
    if (alongside) await db.execute(sql`SELECT ${alongside}`);
    return lookups;
  }
  const index: number[] = [];
  const alternatives: string[] = [];
  slots.forEach((slot, i) => {
    for (const alt of gateAlternatives(slot)) {
      index.push(i + 1);
      alternatives.push(alt);
    }
  });
  const pairs = sql`unnest(${sql.param(index)}::int[], ${sql.param(alternatives)}::text[]) AS h(i, t)`;
  const result = await db.execute<{ i: number; kind: string; id: string; rows: number | null }>(sql`
    SELECT h.i, 'b' AS kind, br.id::text AS id,
           (SELECT count(*) FROM (SELECT 1 FROM product pp WHERE pp.brand_id = br.id
                                   LIMIT ${SMALL_BRAND_ROWS + 1}) x)::int AS rows
      FROM (SELECT DISTINCT h.i, br0.id FROM ${pairs}
              JOIN brand br0 ON h.t <<% ${foldExpr(sql`br0.name`)}) h
      JOIN brand br ON br.id = h.id
    UNION ALL
    SELECT DISTINCT rh.i, 'c' AS kind, cc.id::text AS id, NULL::int AS rows
      FROM (
        SELECT h.i, cr.path FROM ${pairs}
          JOIN category cr ON position('/' IN cr.path) = 0 AND h.t <<% ${foldExpr(sql`cr.name`)}
      ) rh
      JOIN category cc ON split_part(cc.path, '/', 1) = rh.path
    ${alongside ? sql`UNION ALL SELECT 0, 'x', ${alongside}::text, NULL::int` : sql``}
  `);
  const big = new Set<number>();
  for (const row of result.rows) {
    const lookup = lookups[Number(row.i) - 1];
    if (!lookup) continue;
    (row.kind === "b" ? lookup.brandIds : lookup.categoryIds).push(Number(row.id));
    if (row.kind === "b" && Number(row.rows) > SMALL_BRAND_ROWS) big.add(Number(row.i) - 1);
  }
  lookups.forEach((lookup, i) => {
    if (lookup.brandIds.length > 0 && lookup.categoryIds.length === 0 && !big.has(i)) {
      lookup.smallBrands = true;
    }
  });
  return lookups;
}

/**
 * Bir slotun indeksli eslesmesi: alternatiflerinden biri katlanmis baslikta,
 * markada ya da ana kategori adinda gecer. Baslik kosullari bolumun kismi trigram
 * GIN'ini (kok regex'i; 1-2 harfli kelimede `<<%`), marka/kategori kosullari kendi
 * btree indekslerini kullanir; eslesen marka/kategori `slotLookupCtes`ten okunur.
 * `slotNumber` 1'den baslar.
 */
function slotMatch(slot: readonly string[], lookup: SlotLookup | undefined, alias: string): SQL {
  const byLookup = slotLookupMatch(lookup, alias);
  return byLookup
    ? sql`(${slotTitleMatch(slot, alias)} OR ${byLookup})`
    : slotTitleMatch(slot, alias);
}

/** Slotun baslik kosullarinin her biri (bolum GIN'i): alternatif basina bir kosul. */
function slotTitleArms(slot: readonly string[], alias: string): SQL[] {
  const title = foldedTitleExpr(sql.raw(`${alias}.title`));
  return retrievalArms(slot).map(({ alt, pattern }) =>
    pattern === null ? sql`${alt}::text <<% ${title}` : sql`${title} ~ ${pattern}::text`,
  );
}

/**
 * Bir slotun kok regex'leri tek alternasyonlu regex'e iner: `\m(?:gunl|raha|casu)`.
 * Ayni satir kumesi; ancak planlayici trigram yuklemine sabit tahmin verir ve VEYA'li
 * N kosulu N kat genis sanir. "gunluk kullanim laptop" (gunluk = rahat/casual/daily)
 * bir eksik dalinda VEYA grubunu indeksle kesistirmeyip 126 bin "laptop" satirinin
 * her birinde dort regex calistiriyordu (5,3 sn); tek regex BitmapAnd'e girer (60 ms,
 * uretimde olculdu). Tek alternatifte desen aynen kalir. 1-2 harfli `<<%` kollari ayri.
 */
export function combinedSlotPattern(patterns: readonly string[]): string | null {
  if (patterns.length === 0) return null;
  if (patterns.length === 1) return patterns[0] as string;
  return `\\m(?:${patterns.map((pattern) => pattern.replace(/^\\m/, "")).join("|")})`;
}

/** Slotun yalnizca baslik kosulu (bolum GIN'i): kok regex'leri tek kosulda. */
function slotTitleMatch(slot: readonly string[], alias: string, indexed = true): SQL {
  const folded = foldedTitleExpr(sql.raw(`${alias}.title`));
  // `|| ''` ifadeyi indeks ifadesinden ayirir: marka kisitli dalda planlayici dev trigram taramasini
  // marka bitmap'iyle kesistirmek yerine markanin satirlarini suzer.
  const title = indexed ? folded : sql`(${folded} || '')`;
  const arms = retrievalArms(slot);
  const combined = combinedSlotPattern(
    arms.flatMap(({ pattern }) => (pattern === null ? [] : [pattern])),
  );
  const parts: SQL[] = [
    ...(combined === null ? [] : [sql`${title} ~ ${combined}::text`]),
    ...arms
      .filter(({ pattern }) => pattern === null)
      .map(({ alt }) => sql`${alt}::text <<% ${title}`),
  ];
  return sql`(${sql.join(parts, sql` OR `)})`;
}

/**
 * Bir dalin slot kosullarinin (her biri VEYA'li alternatifler) VE'si, dagitilmis bicimde: her alternatif
 * birlesimi ayri bir kosul olur ("(a VEYA b) VE (c VEYA d)" -> a VE c, a VE d, b VE c, b VE d). Boylece
 * her kosulun BUTUN slotlari TEK bir GIN taramasinin indeks kosuludur. Dagitilmamis halde planlayici
 * (regex secicilik tahmini ~1 satir) yalniz bir slotun bitmap'ini indeksten alir, oteki slotlari her satirda
 * regex olarak sinar: "kablosuz kulaklik" -> 12 bin "wireless" satirinin hepsi okunup 450'si kalir
 * (800 ms; dagitilmis 50 ms, olculdu, karar 0215). Sonuc kumesi ayni; yalniz aday penceresi (LIMIT)
 * kosullara bolunur. Birlesim sayisi `MAX_CROSS_BRANCHES`i asarsa dagitilmaz (eski biçim).
 */
export const MAX_CROSS_BRANCHES = 24;
function crossAnd(groups: readonly SQL[][], folded: readonly SQL[] = []): SQL[] {
  if (groups.some((group) => group.length === 0)) return [];
  // Cok alternatifli slotlar ("kadin" 10 alternatif) birlesim sayisini patlatir: en genis slot tek bir
  // VEYA'li kosula katlanir (indekste degil satirda sinanir), kalan slotlar dagitilir.
  const parts = groups.map((group) => [...group]);
  const sizeOf = () => parts.reduce((product, group) => product * group.length, 1);
  while (sizeOf() > MAX_CROSS_BRANCHES) {
    let widest = 0;
    parts.forEach((group, i) => {
      if (group.length > (parts[widest] as SQL[]).length) widest = i;
    });
    const group = parts[widest] as SQL[];
    if (group.length === 1) break;
    // Katlanan slot, slotTitleMatch'in tek alternasyonlu regex'iyle yazilir (planlayici BitmapAnd'e
    // sokar); N ayri regex'in VEYA'si N ayri GIN taramasi ve BitmapOr acar (olculdu: "kadin parfum").
    parts[widest] = [folded[widest] ?? sql`(${sql.join(group, sql` OR `)})`];
  }
  let combos: SQL[][] = [[]];
  for (const group of parts) {
    combos = combos.flatMap((combo) => group.map((arm) => [...combo, arm]));
  }
  return combos.map((combo) => sql.join(combo, sql` AND `));
}

/** Slotun marka/ana kategori kosulu (btree); eslesme yoksa null (dal uretilmez). */
function slotLookupMatch(lookup: SlotLookup | undefined, alias: string): SQL | null {
  const a = sql.raw(alias);
  const parts: SQL[] = [];
  if (lookup && lookup.brandIds.length > 0) {
    parts.push(sql`${a}.brand_id = ANY(${sql.param(lookup.brandIds)}::bigint[])`);
  }
  if (lookup && lookup.categoryIds.length > 0) {
    parts.push(sql`${a}.category_id = ANY(${sql.param(lookup.categoryIds)}::bigint[])`);
  }
  if (parts.length === 0) return null;
  return parts.length === 1 ? (parts[0] as SQL) : sql`(${sql.join(parts, sql` OR `)})`;
}

/**
 * Aday dalinin ortak kosullari: yayindaki urun ve urun kolonu filtreleri. Filtreler
 * sonradan `buildFilterClause` ile AYNEN yeniden uygulanir; burada yalnizca sinirli
 * dalin seyrek filtreli bir sorguda eslesmeyen urunlerle dolmasini onler.
 */
function candidateBase(filters: CandidateFilters, alias: string): SQL[] {
  const a = sql.raw(alias);
  const parts: SQL[] = [sql`${a}.publication_state = 'published'`];
  if (filters.category_path) {
    parts.push(sql`${a}.category_id IN (
      SELECT id FROM category WHERE path = ${filters.category_path} OR path LIKE ${filters.category_path} || '/%')`);
  }
  if (filters.color && filters.color.length > 0) {
    parts.push(sql`${a}.color = ANY(${sql.param(filters.color)}::text[])`);
  }
  if (filters.brand_include && filters.brand_include.length > 0) {
    parts.push(sql`${a}.brand_id IN (
      SELECT id FROM brand WHERE name_norm = ANY(${sql.param(filters.brand_include)}::text[]))`);
  }
  if (filters.brand_exclude && filters.brand_exclude.length > 0) {
    parts.push(sql`(${a}.brand_id IS NULL OR ${a}.brand_id NOT IN (
      SELECT id FROM brand WHERE name_norm = ANY(${sql.param(filters.brand_exclude)}::text[])))`);
  }
  // Karar 0156 eki: tum teklifleri dogrulanamayan urun, `LIMIT`ten ONCE aday olmaz; yoksa
  // sinirli pencereyi doldurup guncel urunleri disarida birakir. Politika yoksa maliyetsiz.
  parts.push(productHasVerifiableOfferSql(alias));
  return parts;
}

/**
 * Aday bolumleri (karar 0129). Bir bolumun sinirli dali digerini dolduramaz:
 * 2,8M yurt disi ilan, ayni bas ismi tasiyan TRY teklifli urunleri adaydan
 * itmez. `offer_count` TRY ozetidir; `= 0` bolumu yurt disi ilanlari VE ozeti
 * gecikmis urunleri tasir, yani iki bolum birlikte tum yayindaki urunleri kapsar
 * (hicbir urun bolumsuz kalmaz). Her bolumun kendi kismi baslik GIN'i vardir
 * (migration 0083); kosul ifadeleri indeks yuklemiyle AYNI yazilir.
 */
const PARTITIONS: readonly SQL[] = [sql`p.offer_count > 0`, sql`p.offer_count = 0`];

/**
 * Tek urun icin bas isim eslesmesi (yonetim tanisi): bas isim dalinin kosulu.
 * `<<%` = strict_word_similarity >= `pg_trgm.strict_word_similarity_threshold`
 * (varsayilan 0.5 = TOKEN_MATCH_THRESHOLD). Esik 0.5'in altina inerse aday
 * dallari adaylari kacirir; ikisi birlikte degismeli.
 */
export function headSlotMatch(
  slots: readonly string[][],
  lookups: readonly SlotLookup[],
  alias: string,
): SQL {
  return slotMatch(slots[slots.length - 1] ?? [], lookups[slots.length - 1], alias);
}

/**
 * Bulanik (typo) adimin kelimeleri: yalnizca uzunlar, en uzun once. 3-4 harfte
 * esik 0.3 neredeyse her basligi aday yapar ("pro": 3,77M urunde 588 bin aday,
 * 14 sn, olculdu) ve bir duzeltme degeri tasimaz.
 */
export function fuzzyWords(slots: readonly string[][]): string[] {
  const words = new Set<string>();
  for (const slot of slots) {
    for (const alt of slot) {
      if (!/\s/.test(alt) && alt.length >= FUZZY_MIN_LENGTH) words.add(alt);
    }
  }
  return [...words].sort((a, b) => b.length - a.length).slice(0, FUZZY_MAX_WORDS);
}

/** Aksesuar kademesine ayrilan dal sinirlari: ana urun dali tam sinirda, aksesuar dali kucuk (karar 0197). */
export const ACCESSORY_BRANCH_LIMIT = 100;
/** Kural seti (karar 0225) aksesuar ikiz dalinda kosulun denetlendigi en fazla satir. */
export const ACCESSORY_SCAN_LIMIT = 1500;
/**
 * Karar 0305: kural seti kipinde ana urun dalinin inceledigi satir tavani. Aksesuarin cok, ana urunun
 * seyrek oldugu terimde ("iphone 15": 79 bin yurt disi eslesmesi, 751 ana urun) tavansiz dal butun
 * eslesmeleri agir kural desenine sokuyordu (satir basi ~0,8 ms; uretimde 62 sn, sorgu zaman asimi).
 * Tavan en kotu durumu ~3 sn'ye (4 bin satir) baglar; ana urunu bol terimde dal tavana varmadan durur.
 */
export const MAIN_SCAN_LIMIT = 4_000;

/**
 * Basligin ASIL adi (katlanmis): "+" ve " with " sonrasi (kutu icerigi) ile hediye/kilifli ifadeleri
 * atilir. "iPhone 15 + Kilif Hediyeli", "iPhone 15 Kilifli" ana cihazdir; "iPhone 15 Uyumlu Kilif"
 * degil. Yalnizca aksesuar deseni bu ifadeye uygulanir.
 */
export function accessoryHeadExpr(): SQL {
  const folded = foldedTitleExpr(sql`p.title`);
  return sql`regexp_replace(
    split_part(regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(${folded}, '(^|[^a-z0-9])([a-z])[+]', '\\1\\2 ', 'g'),
          'cpu[[:space:]]*[+][[:space:]]*gpu', 'cpu gpu', 'g'),
        '[[:space:]]*[+][[:space:]]*', ' with ', 'g'),
      'compatible with (([a-z0-9]+[^a-z0-9]+){0,3}(iphone|ipad|phone|smartphone|apple))',
      'compatible for \\1', 'g'), ' with ', 1),
    '([a-z0-9]+ ){0,2}(hediyeli|hediye|hediyesi)( [a-z0-9]+){0,2}|(kilif|kablo|adaptor|sarj|aksesuar|koruyucu|tutucu|aski)(li|lu|siz|suz)($|[^a-z0-9])',
    ' ', 'g')`;
}

/** Asil ad aksesuar desenine uyuyor mu (karar 0197). */
export function accessoryHeadMatch(pattern: string): SQL {
  return sql`${accessoryHeadExpr()} ~ ${pattern}`;
}

export interface CandidateOptions {
  /** Karar 0353: bolum sorgusunda ("mobilya") bolumun kategorileri; kelime gecmeyen urunler de aday olur. */
  departmentIds?: readonly number[];
  /**
   * Ana urun sorgusu: aksesuar basligi ana urun dalindan cikarilir ve kucuk ayri bir dalda
   * (`ACCESSORY_BRANCH_LIMIT`) toplanir. Sirasiz `LIMIT` yuzunden bol aksesuar ana urunu aday
   * havuzundan itmesin (karar 0197); aksesuar elenmez.
   */
  demotedTitlePattern?: string | null | undefined;
  /**
   * Kural seti (karar 0225, `SEARCH_RULES_MODE=on`): `demotedTitlePattern` yerine hazir SQL kosulu
   * (kural asil adi uzerinde). Verilirse desen yok sayilir.
   */
  demotedTitlePredicate?: SQL | null | undefined;
  /** Kural seti: kesin eleme kosulu (acik olumsuzluk, `hard_exclude`); aday sinirindan ONCE dislanir. */
  excludedTitlePredicate?: SQL | null | undefined;
  /** Istek cihazken aksesuarin aday penceresini doldurmasini engeller. */
  excludedTitlePattern?: string | null | undefined;
  requiredTitlePatterns?: readonly string[] | undefined;
  /** `resolveSlotLookups` sonucu; verilmezse marka/kategori dali yoktur. */
  lookups?: readonly SlotLookup[] | undefined;
  limit?: number | undefined;
  /**
   * Bulanik (typo) adim: kok regex'i yazim hatasini tutmaz. Her uzun kelime icin TEK
   * kosullu bir `<<%` dali (esik islem icinde 0.3); kapi yine tum slotlari olcer.
   * Kosullar birlestirilmez: planlayici aksi halde yaygin kisa kelimenin bitmap'ini
   * surup her satirda benzerlik hesaplar.
   */
  fuzzy?: boolean | undefined;
  /**
   * "En iyi firsatlar": yalnizca TRY bolumu ve sisik olmayan fiyat istatistigi olan
   * urun (sekmenin kendi kosulu; aksi halde sinirli dal yurt disi ilanlarla dolar).
   */
  bestDeal?: boolean | undefined;
  /** Yalniz fiyatli (`offer_count > 0`) bolum; yavas yurt disi bolumu atlanir (karar 0216). */
  pricedOnly?: boolean | undefined;
  /**
   * Karar 0236 (`SEARCH_HEAD_POOL=on`): tek slotlu bas isim dalinin havuz anahtari. Taze havuz varsa
   * dal havuzdan (kalite sirali, onceden hesaplanmis) okunur; yoksa trigram dali aynen calisir.
   */
  headPoolKey?: string | null | undefined;
  /** Ana urun dalinin inceleyecegi en fazla satir (zaman asimi geri dususu). */
  mainScanLimit?: number;
}

/** Havuz tazeligi: bundan eski havuz kullanilmaz (gece isi kacarsa trigram dalina donulur). */
export const HEAD_POOL_MAX_AGE_HOURS = 72;

export type HeadPoolMode = "off" | "on";

/**
 * Taze havuz anahtarlari (karar 0236 eki). Havuz dali yalniz BILINEN taze anahtarda kurulur; havuzu
 * olmayan tek slotlu sorgu (or. "galaxy s24") SQL'i birebir eski haliyle calistirir. Onceki surum
 * havuz olmasa da `NOT EXISTS(taze)` korumasiyla trigram dalini sariyordu; planlayici bu InitPlan
 * yuzunden kotu plana dusuyordu (uretim: "galaxy s24" 2,3 -> 13,3 sn, olculdu 5 Ara).
 *
 * Surec onbellegi: anahtar -> kurulma zamani, en cok `HEAD_POOL_FRESH_TTL_MS` eski. Yukleme hatasi
 * bos kume demektir (trigram dali). Gece isi ayni islemde DELETE+INSERT yapar; okuyucu eski ya da
 * yeni havuzu gorur, bos havuz gormez.
 */
export const HEAD_POOL_FRESH_TTL_MS = 5 * 60_000;
let freshPools: { loadedAt: number; builtAt: Map<string, number> } | null = null;
let freshLoading: Promise<void> | null = null;

/** Yalniz testler icin. */
export function resetHeadPoolFreshCache(): void {
  freshPools = null;
  freshLoading = null;
}

/** Bayrak aciksa ve onbellek eskiyse taze anahtarlari yukler (kisa, indeksli okuma). */
export async function refreshHeadPoolFreshKeys(db: Database, now = Date.now()): Promise<void> {
  if (headPoolMode() !== "on") return;
  if (freshPools && now - freshPools.loadedAt < HEAD_POOL_FRESH_TTL_MS) return;
  freshLoading ??= (async () => {
    try {
      const rows = await db.execute<{ key_hash: string; built: string }>(sql`
        SELECT key_hash, (extract(epoch FROM built_at) * 1000)::bigint::text AS built
          FROM search_head_pool_key
         WHERE built_at > now() - make_interval(hours => ${HEAD_POOL_MAX_AGE_HOURS})
           AND size_try + size_foreign > 0
      `);
      freshPools = {
        loadedAt: Date.now(),
        builtAt: new Map(rows.rows.map((row) => [row.key_hash, Number(row.built)])),
      };
    } catch {
      freshPools = { loadedAt: Date.now(), builtAt: new Map() };
    } finally {
      freshLoading = null;
    }
  })();
  await freshLoading;
}

/** Anahtarin taze havuzu var mi (onbellekten; yuklenmediyse hayir). */
export function isHeadPoolFresh(key: string, now = Date.now()): boolean {
  const built = freshPools?.builtAt.get(key);
  return built !== undefined && now - built < HEAD_POOL_MAX_AGE_HOURS * 3_600_000;
}

export function headPoolMode(
  env: Readonly<Record<string, string | undefined>> = process.env,
): HeadPoolMode {
  return env.SEARCH_HEAD_POOL?.trim() === "on" ? "on" : "off";
}

/**
 * Slotun aday kosulunun kararli tanimi (havuz anahtari kaynagi). Istek yolu ve gece isi AYNI
 * fonksiyonu kullanir; kosul degisirse anahtar degisir ve eski havuz okunmaz.
 */
export function headPoolCondition(slot: readonly string[], lookup?: SlotLookup): string {
  return JSON.stringify({
    arms: retrievalArms(slot)
      .map(({ alt, pattern }) => (pattern === null ? `~${alt}` : pattern))
      .sort(),
    brands: [...(lookup?.brandIds ?? [])].sort((a, b) => a - b),
    categories: [...(lookup?.categoryIds ?? [])].sort((a, b) => a - b),
  });
}

/** Anahtar: kosulun FNV-1a 64 bit ozeti (hex, 16 hane). Kriptografik degil; carpisma pratikte yok. */
export function headPoolKey(slot: readonly string[], lookup?: SlotLookup): string {
  const text = headPoolCondition(slot, lookup);
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

/**
 * Sinirli aday kumesi (karar 0129): `cand_raw`, `cand`, `cand_meta` CTE'leri.
 *
 * Her bolum (`PARTITIONS`) icin:
 * - Bas isim dali: bas isim slotu (baslik/marka/ana kategori) eslesen en fazla
 *   `limit` urun — eski `headPrefilter`in kumesi, sinirli.
 * - Siki dal (2+ slot): TUM slotlari eslesen en fazla `limit` urun. Bas isim dali
 *   doldugunda bile en alakali urunler (tum niteleyiciler) aday kalir. Iki slotta
 *   tek daldir (kapi iki slotu da ister).
 * - Bulanik adim: her uzun kelime icin tek kosullu `<<%` dali (`fuzzyWords`).
 * - Metin yoksa: urun kolonu filtreleriyle en fazla `limit` urun.
 *
 * Aday kumesi kapidan (`tokenMatchGate`) ONCE bir kez hesaplanir; teklif secimi,
 * kapi, skor ve tekillestirme yalnizca onun uzerinde calisir. `cand_meta.capped`:
 * toplamin alt sinir oldugu durum. Kapidan gecen her urunu kapsamasi gereken dal
 * sinira ulasti: tek slotta bas isim dali; iki slotta (eksik izni yok) siki dal;
 * uc ve daha cok slotta (bir niteleyici eksik olabilir) yine bas isim dali.
 */
export function candidateCtes(
  slots: readonly string[][],
  filters: CandidateFilters,
  options: CandidateOptions = {},
): SQL {
  const limit = options.limit ?? CANDIDATE_LIMIT;
  const base = candidateBase(filters, "p");
  for (const pattern of options.requiredTitlePatterns ?? []) {
    base.push(sql`${foldedTitleExpr(sql`p.title`)} ~ ${pattern}`);
  }
  if (options.excludedTitlePredicate) base.push(sql`NOT ${options.excludedTitlePredicate}`);
  if (options.excludedTitlePattern) {
    // "Headphones with carrying case" asil cihazdir; kutu icerigi rolunu degistirmez.
    base.push(
      sql`split_part(${foldedTitleExpr(sql`p.title`)}, ' with ', 1) !~ ${options.excludedTitlePattern}`,
    );
  }
  const partitions = options.bestDeal
    ? [
        sql`${PARTITIONS[0] as SQL} AND EXISTS (
          SELECT 1 FROM product_price_stats ps
          WHERE ps.product_id = p.id AND ps.list_price_inflated = FALSE)`,
      ]
    : options.pricedOnly
      ? PARTITIONS.slice(0, 1)
      : PARTITIONS;
  const n = slots.length;
  const lookups = options.lookups ?? [];
  const headLookup = slotLookupMatch(lookups[n - 1], "p");
  const head = slots[n - 1] ?? [];
  const titles = slots.map((slot) => slotTitleMatch(slot, "p"));
  const and = (parts: SQL[]) => sql.join(parts, sql` AND `);
  const or = (parts: SQL[]) => sql`(${sql.join(parts, sql` OR `)})`;
  // Siki aile (1): tum slotlar baslikta; ya da TEK slot markada/kategoride, digerleri
  // baslikta. Kosullar ayni ifade GIN'inde oldugu icin planlayici bitmap duzeyinde
  // kesistirir (marka kolu her slotta olunca tek slotun bitmap'iyle gidip digerlerini
  // satir satir denetliyordu: "bluetooth hoparlor" 3,7 sn, olculdu).
  const arms = slots.map((slot) => slotTitleArms(slot, "p"));
  // Yalniz 2 slotta dagitilir (olculen durum); 3+ slotta dagitma yarar saglamadi (karar 0215).
  const strictTitle = n === 2 ? crossAnd(arms, titles) : n >= 3 ? [and(titles)] : [];
  const strictCap = Math.max(MIN_CROSS_CAP, Math.ceil(limit / Math.max(1, strictTitle.length)));
  const strictConditions: { condition: SQL; cap: number }[] =
    n >= 2
      ? [
          ...strictTitle.map((condition) => ({ condition, cap: strictCap })),
          ...slots.flatMap((_, i) => {
            const byLookup = slotLookupMatch(lookups[i], "p");
            return byLookup
              ? [
                  {
                    condition: and([
                      byLookup,
                      ...slots.flatMap((slot, j) =>
                        j === i
                          ? []
                          : [slotTitleMatch(slot, "p", lookups[i]?.smallBrands !== true)],
                      ),
                    ]),
                    cap: limit,
                  },
                ]
              : [];
          }),
        ]
      : [];
  // Bas isim ailesi (2): tek slotta bas isim (baslik/marka/kategori). 3+ slotta kapi
  // bas ismi ve en fazla BIR eksik niteleyiciyi kabul eder; tam ust kumesi "her seferinde
  // bir niteleyici disarida" kalan n-1 dal: hepsi yalnizca baslik kosulu, GIN'de kesisir.
  // ("bas isim VE herhangi biri" 337 bin "case" icinden kapidan gecemeyen 1000 aday
  // getiriyordu, olculdu.) Bas isim markada/kategorideyse niteleyicilerden biri yeter.
  const others = titles.slice(0, -1);
  const departmentIds = options.departmentIds ?? [];
  // Bolum sorgusunda adaylari kategori dali getirir; yalniz kelimeyle eslesenler (magaza/marka adi) az yer tutar.
  const headCap =
    n >= 3
      ? Math.max(MIN_BRANCH_LIMIT, Math.ceil(limit / (n - 1)))
      : departmentIds.length > 0
        ? Math.min(limit, MIN_BRANCH_LIMIT)
        : limit;
  const headConditions: { condition: SQL; cap: number }[] =
    n === 1
      ? [{ condition: slotMatch(head, lookups[0], "p"), cap: headCap }]
      : n >= 3
        ? [
            // 3+ slotta dagitma OLCULDU ve yarar saglamadi (karar 0215): planlayici dagitilmis kosullari kendi
            // bicimine cevirip en secici slotu satir suzgecine birakti ("kadin omuz cantasi" 3,0 -> 4,9 sn).
            ...others.map((_, skip) => ({
              condition: and([titles[n - 1] as SQL, ...others.filter((_, j) => j !== skip)]),
              cap: headCap,
            })),
            ...(headLookup ? [{ condition: and([headLookup, or(others)]), cap: headCap }] : []),
          ]
        : [];
  const typoWords = options.fuzzy ? fuzzyWords(slots) : [];
  const title = foldedTitleExpr(sql.raw("p.title"));
  const branches: SQL[] = [];
  let sequence = 0;
  // Kapidan gecen her urunu kapsayan dal ailesi: tek slotta bas isim, iki slotta siki,
  // 3+ slotta siki + "bir eksik" dallari (ikisi birlikte).
  const completeKinds = n === 1 || n === 0 ? [2] : n === 2 && allowedMisses(2) === 0 ? [1] : [1, 2];
  partitions.forEach((partition, index) => {
    const where = sql.join([...base, partition], sql` AND `);
    // branch: 10*bolum + (1 siki | 2 bas isim/metinsiz/bulanik)
    const strictBranch = 10 * index + 1;
    const headBranch = 10 * index + 2;
    const branch = (kind: number, condition: SQL | null, cap: number = limit, pool = false) => {
      sequence += 1;
      // Karar 0236: havuz dali bas isim kosulunu zaten saglar (gece hesabi). Anahtar yalniz taze
      // havuzu bilinen sorguda verilir (`isHeadPoolFresh`); trigram dali o zaman hic kurulmaz.
      const filter =
        pool && options.headPoolKey
          ? sql` AND hp.key_hash = ${options.headPoolKey} AND hp.part = ${index}`
          : condition
            ? sql` AND ${condition}`
            : sql``;
      const source = pool
        ? sql`search_head_pool hp CROSS JOIN LATERAL (SELECT p0.* FROM product p0 WHERE p0.id = hp.product_id OFFSET 0) p`
        : sql`product p`;
      const order = pool ? sql` ORDER BY hp.rank` : sql``;
      const demoted =
        options.demotedTitlePredicate ??
        (options.demotedTitlePattern ? accessoryHeadMatch(options.demotedTitlePattern) : null);
      if (!demoted) {
        return sql`(SELECT p.id, ${kind}::int AS branch, ${sequence}::int AS seq, ${cap}::int AS cap
        FROM ${source} WHERE ${where}${filter}${order} LIMIT ${cap})`;
      }
      // Aksesuar ikizi: kind 3 (completeKinds disinda; `capped` yalniz ana urun dalina bakar).
      sequence += 1;
      branches.push(
        options.demotedTitlePredicate
          ? // Karar 0225: kural seti kosulu agirdir; seyrek aksesuarli yaygin terimde ikiz dal butun
            // eslesmeleri tek tek denetliyordu (0197 bilinen siniri, olculdu). Ikiz dal yalniz asagi
            // itilecek aksesuarlari toplar: incelenen satir `ACCESSORY_SCAN_LIMIT` ile sinirlanir.
            sql`(SELECT p.id, ${10 * index + 3}::int AS branch, ${sequence}::int AS seq, ${ACCESSORY_BRANCH_LIMIT}::int AS cap
        FROM (SELECT p.id, p.title FROM ${source} WHERE ${where}${filter}${order} LIMIT ${ACCESSORY_SCAN_LIMIT}) p
        WHERE ${demoted} LIMIT ${ACCESSORY_BRANCH_LIMIT})`
          : sql`(SELECT p.id, ${10 * index + 3}::int AS branch, ${sequence}::int AS seq, ${ACCESSORY_BRANCH_LIMIT}::int AS cap
        FROM ${source} WHERE ${where}${filter} AND ${demoted}${order} LIMIT ${ACCESSORY_BRANCH_LIMIT})`,
      );
      if (options.mainScanLimit !== undefined) {
        return sql`(SELECT p.id, ${kind}::int AS branch, ${sequence - 1}::int AS seq, ${cap}::int AS cap
        FROM (SELECT p.id, p.title FROM ${source} WHERE ${where}${filter}${order} LIMIT ${options.mainScanLimit}) p
        WHERE NOT ${demoted} LIMIT ${cap})`;
      }
      return sql`(SELECT p.id, ${kind}::int AS branch, ${sequence - 1}::int AS seq, ${cap}::int AS cap
        FROM ${source} WHERE ${where}${filter} AND NOT ${demoted}${order} LIMIT ${cap})`;
    };
    if (typoWords.length > 0) {
      // Once dal basina 1000 aday isteniyordu: uzun gorsel tariflerinde her
      // kelime TRY ve yurt disi bolumunde ayri bir buyuk puanlama isi aciyordu.
      const fuzzyCap = Math.max(
        1,
        Math.floor(Math.min(limit, FUZZY_CANDIDATE_LIMIT) / (partitions.length * typoWords.length)),
      );
      for (const word of typoWords)
        branches.push(branch(headBranch, sql`${word}::text <<% ${title}`, fuzzyCap));
      return;
    }
    // Bolum dali metinsiz aramada da kurulur: "mobilya" netlestirmede alan filtresine donusur ve metin bosalir;
    // dal olmazsa bolum urunleri genis kategorinin sirasiz aday kumesine girmez (karar 0353 eki).
    if (departmentIds.length > 0) {
      const inDepartment = sql`p.category_id = ANY(${sql.param([...departmentIds])}::bigint[])`;
      branches.push(branch(n <= 1 ? headBranch : strictBranch, inDepartment));
    }
    if (n === 0) {
      branches.push(branch(headBranch, null));
      return;
    }
    for (const { condition, cap } of strictConditions)
      branches.push(branch(strictBranch, condition, cap));
    // "Bir eksik" dallari bolum basina toplam butceyi paylasir (5 slotta 4 dal x 1000
    // aday puanlamada 2+ sn tutuyordu, olculdu); tek slotta bas isim dali tam sinirdadir.
    // Havuz filtresiz kuruldu: yalniz SAF bas isim sorgusunda kullanilir. Sorgu ek kosul getiriyorsa
    // (filtre, zorunlu/dislanan baslik) havuzun cogu elenir ve trigram dali kapali kalirsa aday
    // kaybolur (yerelde olculdu: aksesuar ve `head_only` adimlari yavasladi).
    const pooled =
      options.headPoolKey &&
      n === 1 &&
      !filters.category_path &&
      (filters.color?.length ?? 0) === 0 &&
      (filters.brand_include?.length ?? 0) === 0 &&
      (filters.brand_exclude?.length ?? 0) === 0 &&
      (options.requiredTitlePatterns?.length ?? 0) === 0 &&
      !options.excludedTitlePredicate &&
      !options.excludedTitlePattern;
    for (const { condition, cap } of headConditions) {
      branches.push(branch(headBranch, condition, cap, Boolean(pooled)));
    }
  });
  return sql`
    cand_raw AS (${sql.join(branches, sql` UNION ALL `)}),
    cand AS (SELECT DISTINCT id FROM cand_raw),
    cand_meta AS (
      SELECT COALESCE(bool_or(n >= cap), FALSE) AS capped
      FROM (SELECT count(*) AS n, max(cap) AS cap FROM cand_raw
             WHERE branch % 10 = ANY(${sql.param(completeKinds)}::int[]) GROUP BY seq) x
    )`;
}

/**
 * `tm` adli LATERAL: `tm.matched` (esigi gecen slot sayisi), `tm.head` (son
 * slotun benzerligi), `tm.rel` (slot benzerliklerinin ortalamasi). Bir slotun
 * benzerligi alternatiflerinin en iyisidir. Slotlar bossa cagrilmaz.
 *
 * Karar 0305: yazim/ek toleransi yalniz kullanicinin kendi ifadesindedir (slotun ilk
 * alternatifi). Sozlukten eklenen es anlamli yalniz kelime basinda gecerse sayilir; aksi halde
 * "cooler" bulanik olarak "cool"u (0,5) kabul edip sogutucu aramasini mouse pad'le doldurur.
 */
export function tokenMatchLateral(
  slots: readonly string[][],
  document: SQL,
  threshold: number = TOKEN_MATCH_THRESHOLD,
): SQL {
  const slotIndex: number[] = [];
  const alternatives: string[] = [];
  const synonym: boolean[] = [];
  slots.forEach((slot, i) => {
    for (const alt of gateAlternatives(slot)) {
      slotIndex.push(i + 1);
      alternatives.push(alt);
      synonym.push(alt !== slot[0]);
    }
  });
  // `g` kabul karari (es anlamli icin kelime basi sart), `v` siralama puani (degismez).
  return sql`LEFT JOIN LATERAL (
    SELECT count(*) FILTER (WHERE s.g >= ${threshold})::int AS matched,
           COALESCE(max(s.g) FILTER (WHERE s.i = ${slots.length}), 0)::double precision AS head,
           avg(s.v)::double precision AS rel
      FROM (
        SELECT u.i,
               max(w.v) AS v,
               max(CASE WHEN u.e AND ${document} !~* ('\\m' || u.t) THEN 0 ELSE w.v END) AS g
          FROM unnest(${sql.param(slotIndex)}::int[], ${sql.param(alternatives)}::text[],
                      ${sql.param(synonym)}::boolean[]) AS u(i, t, e)
         CROSS JOIN LATERAL (SELECT strict_word_similarity(u.t, ${document}) AS v) w
         GROUP BY u.i
      ) s
  ) tm ON TRUE`;
}

/** Aday kapisi: bas isim eslesmeli, niteleyicilerden en fazla `allowedMisses` eksik. */
export function tokenMatchGate(
  slots: readonly string[][],
  threshold: number = TOKEN_MATCH_THRESHOLD,
): SQL {
  const required = slots.length - allowedMisses(slots.length);
  return sql`(tm.head >= ${threshold} AND tm.matched >= ${required})`;
}

/**
 * Karar 0236 gece isi: bir bas isim slotunun bir bolumdeki havuz sorgusu. Istek yolundaki bas isim
 * dalinin AYNI kosulu (`slotMatch` + `candidateBase` + bolum), ama sirasiz `LIMIT` yerine kalite
 * sirali (stokta magaza, teklif sayisi, yeni urun). Sorgu filtresiz kurulur; istek aninda sorgunun
 * kendi filtreleri havuz satirlarina yine uygulanir.
 */
/** Havuz siralamasinda incelenen en cok eslesme (yaygin terimde kurulum suresini sinirlar). */
export const HEAD_POOL_SCAN_LIMIT = 30_000;

/**
 * Havuz sirasinda ikinci geri itme kademesi (karar 0236 eki, yalniz gece havuzu). Uretim olcumunde
 * (5 Ara) havuzun sizintisi yurt disi bolumdeki Ingilizce parca/aksesuar basliklarindan geliyordu:
 * "Drill Chuck ...", "Speaker Carrying Case ... with ...", "For JBL Flip 6 ...", "Drone Frame Arm".
 * Bunlar istek yolu kalibina (`ACCESSORY_TITLE_PATTERN`: aksesuar adi + "for") uymaz; ama "erken
 * gecen, kisa baslik" sirasini kazaniyorlardi. Istek yolunun skorlamasi DEGISMEZ; yalniz hangi
 * 2000 urunun aday havuzuna girdigi degisir. Ana urun sorgusunda (geri itme deseni varken) uygulanir.
 */
export const HEAD_POOL_SOFT_ACCESSORY_WORDS: readonly string[] = [
  "case",
  "cases",
  "cover",
  "covers",
  "carrying",
  "strap",
  "straps",
  "charger",
  "cable",
  "battery",
  "adapter",
  "protector",
  "replacement",
  "spare",
  "part",
  "parts",
  "holder",
  "mount",
  "stand",
  "sleeve",
  "pouch",
  "bag",
  "filter",
  "chuck",
  "bit",
  "bits",
  "kit",
  "frame",
  "arm",
  "arms",
  "motor",
  "blade",
  "blades",
  "nozzle",
  "propeller",
  "propellers",
  "accessory",
  "accessories",
  "kilif",
  "kablo",
  "adaptor",
  "aparat",
  "yedek",
  "parca",
  "aksesuar",
  "ucu",
  "uclari",
  "canta",
  "cantasi",
];

/**
 * Sorgunun bas isminin kendisi geri itilmez ("canta" aramasinda `bag`/`cantasi`, "kilif"ta `kilif`):
 * slot alternatiflerinden biriyle ortak koke sahip kelime listeden cikar. Kalan yoksa `null`.
 */
export function headPoolSoftAccessoryPattern(slot: readonly string[]): string | null {
  const alts = slot.map((alt) => foldForMatch(alt).trim()).filter(Boolean);
  const related = (word: string) =>
    alts.some((alt) =>
      alt.split(/\s+/).some((token) => token.startsWith(word) || word.startsWith(token)),
    );
  const words = HEAD_POOL_SOFT_ACCESSORY_WORDS.filter((word) => !related(word));
  // POSIX kelime sinirlari: \m (baslangic), \M (bitis).
  return words.length === 0 ? null : `^for |\\m(${words.join("|")})\\M`;
}

export function headPoolSelect(
  slot: readonly string[],
  lookup: SlotLookup | undefined,
  part: 0 | 1,
  size: number,
  demotedPattern: string | null = null,
): SQL {
  const where = sql.join(
    [...candidateBase({}, "p"), PARTITIONS[part] as SQL, slotMatch(slot, lookup, "p")],
    sql` AND `,
  );
  const title = foldedTitleExpr(sql`p.title`);
  const patterns = retrievalArms(slot).flatMap(({ pattern }) =>
    pattern === null ? [] : [pattern],
  );
  const combined = combinedSlotPattern(patterns);
  // Bas isim basliga ne kadar erken girerse urun turu o kadar buyuk olasilikla odur ("Kulaklik
  // Bluetooth ..." vs "... kulaklik icin kilif"). Eslesme marka/kategoriden geldiyse en sona.
  const position = combined
    ? sql`COALESCE(NULLIF(regexp_instr(${title}, ${combined}::text), 0), 100000)`
    : sql`100000::int`;
  const demoted = demotedPattern
    ? sql`(CASE WHEN ${accessoryHeadExpr()} ~ ${demotedPattern} THEN 1 ELSE 0 END)`
    : sql`0::int`;
  const softPattern = demotedPattern ? headPoolSoftAccessoryPattern(slot) : null;
  const soft = softPattern
    ? sql`(CASE WHEN ${title} ~ ${softPattern}::text THEN 1 ELSE 0 END)`
    : sql`0::int`;
  // Yurt disi bolumde teklif/stok sayaclari 0'dir; sira bu yuzden baslik sinyalinden gelir.
  return sql`SELECT p.id FROM (
      SELECT p.id, p.title, p.in_stock_count, p.offer_count, p.foreign_offer_count
        FROM product p WHERE ${where} LIMIT ${HEAD_POOL_SCAN_LIMIT}
    ) p
    ORDER BY ${demoted}, ${soft}, ${position}, char_length(p.title), p.in_stock_count DESC,
             (p.offer_count + p.foreign_offer_count) DESC, p.id DESC
    LIMIT ${Math.max(1, Math.floor(size))}`;
}
