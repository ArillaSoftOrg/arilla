/**
 * `SearchIntent` -> mevcut arama (docs/decisions/0074). Ince uyarlayici: ikinci
 * bir arama motoru, sira ya da skor YOK.
 *
 *   SearchIntent -> metin + kisitlar -> `parseQueryText` (mevcut sozluk) -> QueryObject
 *                -> `searchWithFallback` (mevcut asamali arama) -> gercek urunler
 *
 * Model kategori/marka/renk icin serbest metin verir; bunlari katalog kimligine
 * ceviren, katalogda olmayani eleyen mevcut sozluktur. Fiyat dogrudan kurusa
 * cevrilir (CLAUDE.md: tamsayi kurus). Arama yolunda model cagrisi YOK; `semanticShadow` acik ve
 * `SEMANTIC_SEARCH_MODE=shadow` ise sonuc dondukten SONRA arka planda gölge olcum (karar 0178).
 */
import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { withCategoryHint } from "../search/category-source.ts";
import { VARIANT_WORDS, wordsOf } from "../search/fallback/analyze.ts";
import {
  createPostgresSearchProvider,
  createSeedAliasSource,
  type FallbackSearchOptions,
  type FallbackSearchOutcome,
  type RankedSearchItem,
  type Relaxation,
  searchWithFallback,
} from "../search/fallback/index.ts";
import { applyIntentV2 } from "../search/intent-v2-realtime.ts";
import type { LexiconEntry } from "../search/lexicon.ts";
import { loadLexiconCached } from "../search/lexicon-cache.ts";
import { foldTurkish } from "../search/normalize.ts";
import { parseQueryText } from "../search/parse-query.ts";
import { gateItems } from "../search/relevance/gate.ts";
import { requirementFor } from "../search/relevance/load.ts";
import { buildRequirement, relevanceMode } from "../search/relevance/relevance.ts";
import { accessoryGuardFor } from "../search/rules/guard.ts";
import { prepareSearchFilters, serveSemantic } from "../search/search-domain.ts";
import { scheduleSemanticShadow } from "../search/semantic/shadow.ts";
import { normalizeParsedForSearch } from "../search/spelling/apply.ts";
import { demoteSecondary, validSecondaryTerms } from "../search/subtype-intent.ts";
import { buildTextSlots } from "../search/text-match.ts";
import type { QueryFilters, QueryObject, SortMode } from "../search/types.ts";
import { askedCondition } from "./compare-intent.ts";
import { comparisonOptions, searchComparison } from "./compare-routing.ts";
import type { SearchIntent } from "./contract.ts";
import { findExactProducts } from "./exact-product-search.ts";
import {
  brandCriterion,
  coreQuery,
  type ExplicitCriterion,
  explicitCriteria,
  loadCriteriaFacts,
  satisfiesAll,
  titleHasStem,
} from "./explicit-criteria.ts";
import { titleMatchesExact } from "./image-identity.ts";
import { isChatContextV2Enabled } from "./interpreter.ts";
import { dedupeListings, promoteSoft, splitPurposeWords } from "./result-quality.ts";
import { isSearchRecoveryEnabled, type SearchStrategy } from "./search-recovery.ts";

/**
 * Karar 0292: ana urun aramasinda hic ana urun yoksa aksesuarla doldurma. Kural paketi kapaliysa ya da
 * sorgu aksesuar istiyorsa (`guard` false) secenek eklenmez; bugunku davranis aynen kalir.
 */
function mainOnlyOption(text: string): { isAccessoryTitle?: (title: string) => boolean } {
  const guard = accessoryGuardFor(text);
  return guard.mode === "on" && guard.guard ? { isAccessoryTitle: guard.isAccessoryTitle } : {};
}

/** Sohbet sonuc blogunda her sekmede gosterilen en fazla urun sayisi; hepsi ayni sayfada asagiya dizilir. */
export const CHAT_RESULT_LIMIT = 30;

function containsWord(haystack: string, needle: string): boolean {
  return foldTurkish(haystack).includes(foldTurkish(needle));
}

/** Aramada kullanicinin istedigi ama uygulanamayan kisit (arayuz acikca soyler). */
export interface IntentNote {
  kind: "brand_exclude_unresolved";
  value: string;
}

/** `brand.name_norm` bicimi: katlanmis, yalniz harf/rakam ("Philips Avent" -> "philipsavent"). */
function brandNorm(brand: string): string {
  return foldTurkish(brand)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

/** Markasi bos ilanlar icin: baslikta dislanan marka sozcuk olarak geciyor mu. */
function titleNamesBrand(title: string, brands: readonly string[]): boolean {
  const words = ` ${foldTurkish(title)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .join(" ")} `;
  return brands.some((brand) => {
    const name = foldTurkish(brand)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .join(" ");
    return name !== "" && words.includes(` ${name} `);
  });
}

function excludeResolves(brand: string, lexicon: readonly LexiconEntry[]): boolean {
  const parsed = parseQueryText(`${brand} olmasın`, lexicon);
  return (parsed.filters.brand_exclude?.length ?? 0) > 0;
}

/** Sozluk ayristiricisina verilen tek metin: niyetin metinsel kisitlari. */
export function intentSearchText(intent: SearchIntent, lexicon?: readonly LexiconEntry[]): string {
  const parts = [intent.query];
  const add = (value: string | null) => {
    if (value && !containsWord(parts.join(" "), value)) parts.push(value);
  };
  add(intent.brand);
  for (const color of intent.colors) add(color);
  // Marka dislama: ayristiricinin mevcut "olmasin" kalibi. Sozlukte karsiligi olmayan
  // marka metne EKLENMEZ: yoksa "olmasin" denen marka kapiya zorunlu terim olurdu.
  for (const brand of intent.excludeBrands) {
    if (lexicon === undefined || excludeResolves(brand, lexicon)) parts.push(`${brand} olmasın`);
  }
  return parts.join(" ");
}

export function intentNotes(intent: SearchIntent, lexicon: readonly LexiconEntry[]): IntentNote[] {
  // Dislama sozlukten bagimsiz uygulanir (marka tablosu + baslik); not yalniz uygulanamayan icindir.
  return intent.excludeBrands
    .filter((brand) => brandNorm(brand) === "" && !excludeResolves(brand, lexicon))
    .map((value) => ({ kind: "brand_exclude_unresolved" as const, value }));
}

export function intentSortMode(intent: SearchIntent): SortMode {
  return intent.sort === "cheapest" ? "best_deal" : "balanced";
}

/**
 * Saf: sozluk disaridan gelir. Arama metninden sozlukle cikan kategori kesin filtredir
 * (`explicit_text_verified`). Modelin ayrica tahmin ettigi `intent.category` ise yalniz
 * siralama ipucudur (`category_hint`, karar 0190): urun dislamaz, kategorisiz urun aday kalir.
 * Sozlukte karsiligi yoksa hic eklenmez.
 */
export function intentToQueryObject(
  intent: SearchIntent,
  lexicon: readonly LexiconEntry[],
): QueryObject {
  const parsed = parseQueryText(intentSearchText(intent, lexicon), lexicon);
  let filters: QueryFilters = { ...parsed.filters };

  if (filters.category_path === undefined && intent.category) {
    filters = withCategoryHint(
      filters,
      parseQueryText(intent.category, lexicon).filters.category_path,
    );
  }
  if (intent.priceMin !== null) filters.price_min = intent.priceMin * 100;
  if (intent.priceMax !== null) filters.price_max = intent.priceMax * 100;
  if (intent.size && filters.size_norm === undefined) {
    filters.size_norm = foldTurkish(intent.size).trim().replace(/\s+/g, "-");
  }
  // Uretim sozlugunde marka kaydi olmayabilir: acik dislama sozluge bagli kalmadan filtre olur.
  const excluded = intent.excludeBrands.map(brandNorm).filter((value) => value !== "");
  if (excluded.length > 0) {
    filters.brand_exclude = [...new Set([...(filters.brand_exclude ?? []), ...excluded])];
  }
  // Karar 0305: kullanicinin istedigi alt tur asla geri itilmez (sunucu dogrular).
  const secondary = validSecondaryTerms(intent.secondaryTerms, [
    intent.query,
    intent.brand,
    ...Object.values(intent.attributes),
  ]);
  return {
    ...parsed,
    filters,
    sort: intentSortMode(intent),
    ...(secondary.length > 0 ? { secondary_terms: secondary } : {}),
  };
}

/** Karar 0300: zorunlu kelimeli arama bu kadar sonuc verdiyse tercih kelimeleri gevsetilmez. */
const SOFT_STRICT_MIN_RESULTS = 12;

export interface IntentSearchOptions {
  /** Ic kullanim: yumusak tercih yedegini atla (zorunlu kelimeli aramayi calistirirken). */
  skipSoft?: boolean;
  page?: number;
  pageSize?: number;
  lexicon?: readonly LexiconEntry[];
  /** Siralama; verilmezse niyetin tercihi (`cheapest` -> `best_deal`). `closest_match` metin aramasinda yoktur. */
  sort?: SortMode;
  /** Arama sorgusunun ust siniri (SET LOCAL statement_timeout); asilinca `IntentSearchTimeoutError`. */
  timeoutMs?: number;
  /**
   * Karar 0178: gölge anlamsal olcum (yalnizca `SEMANTIC_SEARCH_MODE=shadow` iken). Sonucu
   * DEGISTIRMEZ ve beklenmez. Varsayilan kapali: olcum betikleri ve sekme degisimi tetiklemez.
   */
  semanticShadow?: boolean;
  /**
   * Bu aramayi baslatan ham kullanici mesaji. `CHAT_COMPARE_SAFE=on` ve mesaj karsilastirma ise
   * secenekler AYRI aranir (karar 0271); aksi halde arama degismez.
   */
  comparisonMessage?: string | null;
  /** Onceki kullanici mesajlari, en yeni once (takip mesajinda es model; karar 0272). */
  comparisonEarlier?: readonly string[];
  /** `false`: anlamsal sunum atlanir (secenek aramalari ek sorgu vektoru uretmez). */
  semantic?: boolean;
  /** Karar 0346: tekrar denemenin stratejisi; verilmezse bugunku arama. */
  strategy?: SearchStrategy;
  /** `false`: nitelik dogrulamali ek genis arama kosulmaz (secenek ve tam urun alt aramalari). */
  recover?: boolean;
}

/** Karar 0346: sabirli denemede istege bagli adimlarin suresi (ilk denemede 4 / 6 sn). */
const PATIENT_STAGE_BUDGET_MS = 12_000;
const PATIENT_TIME_BUDGET_MS = 25_000;
/** Dar denemede es anlamlisiz aramanin ve yalniz-fiyatli son carenin sureleri. */
const NARROW_SEARCH_TIMEOUT_MS = 20_000;
const PRICED_SEARCH_TIMEOUT_MS = 12_000;
/** Nitelik dogrulamali genis arama: sure ve incelenen aday penceresi. */
const VERIFIED_SEARCH_TIMEOUT_MS = 12_000;
const VERIFIED_WINDOW = 96;
const VERIFIED_WINDOW_PATIENT = 300;

export const INTENT_SEARCH_TIMEOUT_MS = 45_000; // karar 0226; 0251: kullanici bekler, tekrar denemek yerine uzun sure

export class IntentSearchTimeoutError extends Error {
  constructor() {
    super("intent search timed out");
    this.name = "IntentSearchTimeoutError";
  }
}

export interface IntentSearchResult {
  outcome: FallbackSearchOutcome;
  /** Gorunen urunlerden fiyat kisitini ihlal edenler elendi mi (kart fiyati != filtre fiyati). */
  droppedForPrice: number;
  notes: IntentNote[];
  /** Arama kisit gevsetti mi (renk, beden, kategori, sozcuk...): arayuz sessizce gizlemez. */
  relaxed: Relaxation[];
  /** Karsilastirmada katalogda eslesmesi bulunamayan seceneklerin sira numaralari. */
  compareMissing?: number[];
}

function withinPrice(price: number | null, intent: SearchIntent): boolean {
  if (price === null) return true;
  if (intent.priceMin !== null && price < intent.priceMin * 100) return false;
  if (intent.priceMax !== null && price > intent.priceMax * 100) return false;
  return true;
}

function isTimeout(error: unknown): boolean {
  const code =
    (error as { code?: string; cause?: { code?: string } } | null)?.cause?.code ??
    (error as { code?: string } | null)?.code;
  return code === "57014";
}

/**
 * Niyeti mevcut aramada calistirir. Sorgu kendi islemi icinde `statement_timeout`
 * ile sinirlidir (baglanti sinirsiz tutulmaz). Kart fiyati (secilen teklif) ile filtre
 * fiyati (`product.min_price`) ayrisabilir: kullanici "2500 TL altı" dediyse ustunde
 * gorunen kart gosterilmez.
 */
export async function searchByIntent(
  db: Database,
  intent: SearchIntent,
  options: IntentSearchOptions = {},
): Promise<IntentSearchResult> {
  const lexicon = options.lexicon ?? (await loadLexiconCached(db));
  if (intent.exactQuery) return searchExactFirst(db, intent, { ...options, lexicon });
  // Karar 0299: tercih/kullanim amaci kelimeleri zorunlu baslik kelimesi olmaz (yumusak terim).
  const quality = process.env.SEARCH_QUALITY_V2?.trim().toLowerCase() === "on";
  let softWords: string[] = [];
  if (!options.skipSoft && process.env.CHAT_SOFT_PREFERENCES?.trim().toLowerCase() === "on") {
    const split = splitPurposeWords(intent.query, intent.attributes);
    if (split.soft.length > 0) {
      // Once kelimeler ZORUNLU aranir: yeterli sonuc varsa kullanicinin sectigi sey ("arac") ayirt edicidir
      // ve gevsetilmez. Yalniz sonuc azsa ("yuksek performans" 9 urun) tercih yumusatilir.
      const strict = await searchByIntent(db, intent, { ...options, skipSoft: true });
      if (strict.outcome.items.length >= SOFT_STRICT_MIN_RESULTS) return strict;
      softWords = split.soft;
      intent = { ...intent, query: split.query };
    }
  }
  const compared =
    (options.page ?? 1) === 1
      ? comparisonOptions(options.comparisonMessage, {
          query: intent.query,
          earlier: options.comparisonEarlier ?? [],
        })
      : null;
  if (compared) {
    const routed = await searchComparison(
      intent,
      compared,
      (optionIntent) =>
        searchByIntent(db, optionIntent, {
          ...options,
          lexicon,
          comparisonMessage: null,
          semantic: false,
          semanticShadow: false,
          recover: false,
        }),
      options.pageSize ?? CHAT_RESULT_LIMIT,
      askedCondition(options.comparisonMessage ?? ""),
    );
    if (routed) return routed;
    // Sozcuk secenekleri eslesmedi: bugunku arama, ama karsilastirilamadigi SOYLENIR.
    const plain = await searchByIntent(db, intent, { ...options, comparisonMessage: null });
    return { ...plain, compareMissing: compared.map((_, i) => i) };
  }
  // Karar 0190: metin kaynakli kesin kategori katalogda dogrulanir (yoksa ipucu); /ara ile ayni adim.
  const prepare = async (from: SearchIntent): Promise<QueryObject> => {
    let query = await prepareSearchFilters(db, {
      ...intentToQueryObject(from, lexicon),
      ...(options.sort ? { sort: options.sort } : {}),
    });
    // Plan F6 (karar 0248): saklanmis, dogrulanmis IntentV2 yorumu yalniz BOS filtre alanlarini
    // doldurur (`applyIntentPlan`, H kipi). Model cagrilmaz (0234 cagri butcesi); hata aramayi etkilemez.
    if (isChatContextV2Enabled() && from.query.trim() !== "") {
      const v2 = await applyIntentV2(db, from.query, query, { storedOnly: true, lexicon }).catch(
        () => null,
      );
      if (v2?.applied) query = v2.parsed;
    }
    // Karar 0172 (plan A3c): ana sayfayla ayni yazim duzeltmesi. Bayrak kapaliysa/golgedeyse `parsed`
    // aynen doner; acikken duzeltme slota ALTERNATIF eklenir (onbellege yazilmaz), hata aramayi bozmaz.
    return normalizeParsedForSearch(db, query);
  };
  const parsed = await prepare(intent);
  const strategy = options.strategy ?? "standard";
  const timeoutMs = Math.max(1, Math.floor(options.timeoutMs ?? INTENT_SEARCH_TIMEOUT_MS));
  const attempt = (
    query: QueryObject,
    budgetMs: number,
    fallback: Pick<FallbackSearchOptions, "timeBudgetMs" | "stageBudgetMs"> = {},
    window?: number,
  ) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('statement_timeout', ${String(budgetMs)}, true)`);
      return searchWithFallback(
        createPostgresSearchProvider(tx as unknown as Database),
        {
          parsed: query,
          sort: query.sort,
          page: window === undefined ? (options.page ?? 1) : 1,
          pageSize: window ?? options.pageSize ?? CHAT_RESULT_LIMIT,
        },
        { aliases: createSeedAliasSource(), ...mainOnlyOption(query.text), ...fallback },
      );
    });
  let outcome: FallbackSearchOutcome;
  // Karar 0305: sure iki denemeye bolunur. Ilk deneme zaman asimina duserse es anlamli dallari
  // ("orta" + "table" gibi indekste milyonlarca satira yayilan birlesimler) ve tavansiz tarama olmadan
  // bir kez daha denenir. Zamaninda biten sorgunun sonucu degismez. Pay 4/5: uretimde 34 sn'de
  // basariyla biten sorgular var (506 sorguluk olcum); 30 sn siniri onlari kotu yedege dusuruyordu.
  // Sabirli deneme (karar 0346) tam aramayi degil kesilen adimlari uzatir; toplam, talep suresinin altinda kalir.
  const recovery = isSearchRecoveryEnabled();
  const firstPage = (options.page ?? 1) === 1;
  // Acik nitelik varsa daha genis pencere okunur: dogrulanamayanlar elenince liste gereksiz kisalmaz.
  const verifyWindow =
    recovery &&
    firstPage &&
    options.recover !== false &&
    (brandCriterion(intent) !== null || explicitCriteria(intent, lexicon).length > 0)
      ? VERIFIED_WINDOW
      : undefined;
  const firstBudget =
    strategy === "patient"
      ? Math.min(timeoutMs, NARROW_SEARCH_TIMEOUT_MS)
      : Math.max(1, Math.floor((timeoutMs * 4) / 5));
  const narrowQuery = (scope: "bounded" | "priced"): QueryObject => ({
    ...parsed,
    text_slots: buildTextSlots(parsed.unparsed, []),
    candidate_scope: scope,
  });
  if (strategy === "narrow") {
    // Karar 0346: genis arama daha once bitmedi; ayni sorguyu ayni sureyle tekrarlamak yerine daralt.
    try {
      outcome = await attempt(
        narrowQuery("bounded"),
        Math.min(timeoutMs, NARROW_SEARCH_TIMEOUT_MS),
      );
    } catch (error) {
      if (!isTimeout(error)) throw error;
      try {
        const priced = await attempt(narrowQuery("priced"), PRICED_SEARCH_TIMEOUT_MS);
        // Yalniz fiyatli urunler tarandi: sonuc eksiktir, bos ise kesin "yok" degildir.
        outcome = {
          ...priced,
          trace: { ...priced.trace, truncated: true, exactCompleted: false },
        };
      } catch (pricedError) {
        if (isTimeout(pricedError)) throw new IntentSearchTimeoutError();
        throw pricedError;
      }
    }
  } else {
    try {
      outcome = await attempt(
        parsed,
        firstBudget,
        strategy === "patient"
          ? { stageBudgetMs: PATIENT_STAGE_BUDGET_MS, timeBudgetMs: PATIENT_TIME_BUDGET_MS }
          : {},
        verifyWindow,
      );
    } catch (error) {
      if (!isTimeout(error)) throw error;
      try {
        outcome = await attempt(narrowQuery("bounded"), Math.max(1, timeoutMs - firstBudget));
      } catch (retryError) {
        if (isTimeout(retryError)) throw new IntentSearchTimeoutError();
        throw retryError;
      }
    }
  }

  // Anlamsal sunum (karar 0190), islem DISINDA: kapaliyken I/O yok; her hatada metin sonucu aynen.
  if (options.semantic !== false) {
    outcome = (
      await serveSemantic(db, parsed, outcome, {
        page: options.page ?? 1,
        sort: parsed.sort,
      })
    ).outcome;
  }

  if (options.semanticShadow) {
    // Islem disinda, beklenmeden: dis API beklemesi arama isleminin icinde gecmez.
    const remainder = parsed.unparsed.trim();
    scheduleSemanticShadow(db, {
      semanticText: remainder === "" ? parsed.text : remainder,
      queryText: parsed.text,
      filters: parsed.filters,
      textItems: outcome.items.map((item) => ({ productId: item.productId, title: item.title })),
      topN: options.pageSize ?? CHAT_RESULT_LIMIT,
    });
  }

  // Tam esleme de dogrulanir: metin kapisi 3+ kelimede bir niteleyicinin eksik olmasina izin verir
  // ("siyah Nike kosu ayakkabisi" icin beyaz Nike ve markasiz siyah ayakkabi da kapidan gecer).
  if (recovery && firstPage && (outcome.mode !== "results" || verifyWindow !== undefined)) {
    outcome = await honourExplicitCriteria(db, intent, parsed, lexicon, outcome, {
      broad:
        options.recover === false
          ? null
          : async (broadIntent) =>
              attempt(
                await prepare(broadIntent),
                VERIFIED_SEARCH_TIMEOUT_MS,
                // Yalniz tam adim kullanilir; gevsetme adimlari kosulmaz.
                { timeBudgetMs: -1 },
                strategy === "patient" ? VERIFIED_WINDOW_PATIENT : VERIFIED_WINDOW,
              ),
      limit: options.pageSize ?? CHAT_RESULT_LIMIT,
    });
  }

  // Karar 0370: ekrandaki (ve danismanin okudugu) liste son kapidan gecer: ek genis arama niteligi
  // sorgudan cikarmis olabilir.
  const relevance = relevanceMode();
  if (relevance !== "off") {
    const items = gateItems(relevance, await requirementFor(db, parsed), outcome.items);
    if (items.length !== outcome.items.length) {
      outcome = {
        ...outcome,
        items,
        total: Math.max(items.length, outcome.total - (outcome.items.length - items.length)),
        ...(items.length === 0 ? { mode: "empty" as const, total: 0 } : {}),
      };
    }
  }

  let ranked = quality ? dedupeListings(outcome.items) : outcome.items;
  // Karar 0305: anlamsal birlestirme sirayi degistirebilir; ikincil alt tur yine sonda kalir.
  ranked = [...demoteSecondary(ranked, parsed.secondary_terms)];
  if (softWords.length > 0 && parsed.sort === "balanced") ranked = promoteSoft(ranked, softWords);
  const allowed = ranked.filter((item) => !titleNamesBrand(item.title, intent.excludeBrands));
  const kept = allowed.filter((item) => withinPrice(item.minPrice, intent));
  const droppedForPrice = allowed.length - kept.length;
  const relaxed = new Set<Relaxation>(outcome.trace.relaxed);
  if (outcome.mode !== "results")
    for (const item of outcome.items) for (const r of item.match.relaxed) relaxed.add(r);
  return {
    outcome:
      !quality &&
      softWords.length === 0 &&
      !parsed.secondary_terms &&
      kept.length === outcome.items.length
        ? outcome
        : { ...outcome, items: kept },
    droppedForPrice,
    notes: intentNotes(intent, lexicon),
    relaxed: [...relaxed],
  };
}

/**
 * Yakin sonuc urun adini tasiyor mu. Urun turu eksikse ("saatci tezgahi" icin mum) urun alakasizdir;
 * model/surum farki ("iPhone 17 Pro" icin 16 Pro) "en yakin" olarak gosterilmeye devam eder.
 * Bas isim kosulu yalniz kullanici nitelik de soylediyse uygulanir: niteliksiz sorguda ("laptop fani")
 * yabanci dilde yazilmis dogru urun da "eksik" gorunur ve kalite kapisi bu elemeyi reddetti.
 */
function namesTheProduct(item: RankedSearchItem, core: string, described: boolean): boolean {
  const isWord = (word: string) => !/\d/.test(word) && !VARIANT_WORDS.has(word);
  const missing = item.match.missing
    .flatMap((token) => token.split(" "))
    .filter((word) => isWord(word) && !titleHasStem(word, item.title));
  if (missing.length === 0) return true;
  if (item.match.tier === "related") return false;
  if (!described) return true;
  const head = wordsOf(core).at(-1);
  return head === undefined || !missing.includes(head);
}

/**
 * Karar 0346: tam eslesme yokken gosterilecek her urun, kullanicinin acikca soyledigi nitelikleri
 * kanitlamak zorundadir. Once mevcut yakin sonuclar suzulur; hicbiri kalmazsa urun adi genis aranir ve
 * nitelikler urun kaydinda dogrulanir. Kanitlayan urun yoksa liste BOS doner; kesilen tarama
 * `truncated` kalir (kesin "yok" sayilmaz). Marka, butce, beden ve dislama SQL filtresinde kalir.
 */
async function honourExplicitCriteria(
  db: Database,
  intent: SearchIntent,
  parsed: QueryObject,
  lexicon: readonly LexiconEntry[],
  outcome: FallbackSearchOutcome,
  options: {
    broad: ((intent: SearchIntent) => Promise<FallbackSearchOutcome>) | null;
    limit: number;
  },
): Promise<FallbackSearchOutcome> {
  // Renk cogu kez metinden filtreye cevrilir; niyette ayri alan olmasa da acik kriterdir.
  const criteria: ExplicitCriterion[] = explicitCriteria(
    {
      query: intent.query,
      attributes: intent.attributes,
      colors: [...new Set([...intent.colors, ...(parsed.filters.color ?? [])])],
    },
    lexicon,
  );
  const core = coreQuery(intent.query, criteria);
  // Marka arama metninde KALIR (ayristirilan nitelik degildir) ama her urunde kanitlanir.
  const brand = brandCriterion(intent);
  const required = brand ? [...criteria, brand] : criteria;
  const proven = async (items: readonly RankedSearchItem[]): Promise<RankedSearchItem[]> => {
    if (required.length === 0 || items.length === 0) return [...items];
    const facts = await loadCriteriaFacts(
      db,
      items.map((item) => item.productId),
    );
    return items.filter((item) =>
      satisfiesAll(required, {
        title: item.title,
        brandName: item.brandName,
        facts: facts.get(item.productId) ?? [],
      }),
    );
  };
  const size = intent.size ? wordsOf(intent.size) : [];
  const near = (await proven(outcome.items)).filter(
    (item) =>
      (outcome.mode === "results" ||
        namesTheProduct(item, core ?? intent.query, criteria.length > 0)) &&
      (!item.match.relaxed.includes("size") ||
        (size.length > 0 && size.every((word) => wordsOf(item.title).includes(word)))),
  );
  if (near.length > 0)
    return {
      ...outcome,
      items: near.slice(0, options.limit),
      // Hicbir urun elenmediyse katalog toplami gecerlidir.
      total:
        outcome.mode === "results" && near.length === outcome.items.length
          ? outcome.total
          : near.length,
    };

  const empty = (truncated: boolean): FallbackSearchOutcome => ({
    ...outcome,
    mode: "empty",
    items: [],
    total: 0,
    trace: { ...outcome.trace, mode: "empty", resultCount: 0, relaxed: [], truncated },
  });
  const cut = outcome.trace.truncated;
  if (!options.broad || core === null) return empty(cut);
  let broad: FallbackSearchOutcome;
  try {
    broad = await options.broad({ ...intent, query: core, colors: [] });
  } catch (error) {
    if (!isTimeout(error)) throw error;
    return empty(true);
  }
  const candidates = broad.mode === "results" ? broad.items : [];
  const verified = await proven(candidates);
  if (verified.length === 0) {
    // Pencereye sigmayan aday incelenmedi: tarama eksiktir.
    return empty(cut || (broad.mode === "results" && broad.total > candidates.length));
  }
  const items = verified.slice(0, options.limit);
  return {
    mode: "results",
    items,
    total: verified.length,
    sort: outcome.sort,
    trace: {
      ...broad.trace,
      mode: "results",
      resultCount: verified.length,
      relaxed: [],
      truncated: broad.total > candidates.length,
    },
  };
}

/**
 * Karar 0340: once tam urun, sonra benzerleri. Tam kademeye yalniz basligi kimligi dogrulayan
 * kayitlar girer; fiyat siralamasinda ve sonraki sayfalarda kademe uygulanmaz.
 */
async function searchExactFirst(
  db: Database,
  intent: SearchIntent,
  options: IntentSearchOptions,
): Promise<IntentSearchResult> {
  const { exactQuery = "", ...similar } = intent;
  // Taninan urunun sozcukleri "geri itilecek alt tur" sayilmaz.
  const kept = similar.secondaryTerms?.filter((term) => !titleMatchesExact(exactQuery, term));
  const baseIntent = { ...similar, ...(kept ? { secondaryTerms: kept } : {}) };
  const sort = options.sort ?? intentSortMode(intent);
  if ((options.page ?? 1) !== 1 || sort !== "balanced")
    return searchByIntent(db, baseIntent, options);
  // Iki arama birlikte kosar. Tam urun yalniz basliktan bulunur; suzgec kullanicinin kosullaridir.
  const exactItems = async (): Promise<RankedSearchItem[]> => {
    const lexicon = options.lexicon ?? (await loadLexiconCached(db));
    const { filters } = await prepareSearchFilters(
      db,
      intentToQueryObject({ ...similar, query: "" }, lexicon),
    );
    const found = await findExactProducts(db, exactQuery, { rankQuery: similar.query, filters });
    const relevance = relevanceMode();
    // Tam urunun turu kimliginden bellidir; renk, butce ve dislama yine zorunludur.
    const cards =
      relevance === "off"
        ? found
        : gateItems(
            relevance,
            buildRequirement({ text: intentSearchText(similar, lexicon), filters }, null),
            found,
          );
    return cards
      .filter(
        (card) =>
          withinPrice(card.minPrice, intent) && !titleNamesBrand(card.title, intent.excludeBrands),
      )
      .map((card) => ({
        ...card,
        match: { tier: "exact", score: 0, stage: "exact", relaxed: [], missing: [] },
      }));
  };
  const [base, first] = await Promise.all([
    searchByIntent(db, baseIntent, options),
    exactItems().catch((error: unknown) => {
      console.error("[sohbet] exact product search failed", isTimeout(error) ? "timeout" : "error");
      return [];
    }),
  ]);
  if (first.length === 0) return base;
  const seen = new Set(first.map((item) => item.productId));
  const items = [...first, ...base.outcome.items.filter((item) => !seen.has(item.productId))].slice(
    0,
    options.pageSize ?? CHAT_RESULT_LIMIT,
  );
  return {
    ...base,
    outcome: {
      ...base.outcome,
      items,
      total: Math.max(base.outcome.total, items.length),
      // Taninan urun bulundu: "birebir eslesme yok" denmez.
      mode: "results",
    },
    relaxed: [],
  };
}
