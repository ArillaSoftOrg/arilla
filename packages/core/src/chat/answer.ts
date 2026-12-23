/**
 * Sonuçlar hakkında delilli model cevabı (karar 0203; plan Faz 7, A' pilotu). Saf fonksiyonlar:
 * DB/ağ/model yok. Model çıktısı `unknown`dır; `validateAnswer` geçmeden kullanıcıya gitmez.
 *
 * İlke: model YALNIZ o turda verilen doğrulanmış ürün gerçeklerinden yazar ve her paragrafı bir
 * alıntıyla (delil) destekler. Sunucu alıntıyı gerçekle karşılaştırır; rakamlı her sözcük bir
 * alıntıda bulunmalıdır. Katalogda teknik özellik/kalite verisi YOKTUR: bu tür iddialar reddedilir.
 */
import { cleanText } from "./contract.ts";
import { buildResultCommentary } from "./result-commentary.ts";

/** Modele giden ürün gerçeği sayısı (ve `p1..p8` kimlik uzayı). */
export const RESULT_FACT_LIMIT = 8;
export const ANSWER_MAX_PARAGRAPHS = 3;
export const ANSWER_MAX_EVIDENCE = 8;
const PARAGRAPH_MIN = 20;
const PARAGRAPH_MAX = 400;
/** Karar 0274: çok satırlı (liste/tablo/başlık) blok için sınır; toplam `chat_message` sınırının altında. */
const BLOCK_MAX = 900;
const ANSWER_MAX_CHARS = 1_900;
const QUOTE_MIN = 1;
const QUOTE_MAX = 100;

export const EVIDENCE_FIELDS = ["title", "price", "brand", "store", "offer_count"] as const;
export type EvidenceField = (typeof EVIDENCE_FIELDS)[number];

/**
 * Modele giden tek ürün gerçeği. Fiyat TL tam sayı; yoksa `null`.
 *
 * Yurt dışı (ör. AliExpress) tekliflerde `price_try` kartta gösterilen KURLA ÇEVRİLMİŞ yaklaşık
 * tutardır (karar 0129/0132): `price_approx: true` ile işaretlenir ve `price_date` yalnız kur tarihi
 * biliniyorsa (YYYY-MM-DD) dolar. Kesin TRY fiyatta ikisi de yoktur (alan hiç eklenmez).
 */
export interface ResultFact {
  id: string;
  title: string;
  brand: string | null;
  store: string | null;
  price_try: number | null;
  offer_count: number | null;
  price_approx?: true;
  price_date?: string;
}

export interface AnswerEvidence {
  item: string;
  field: EvidenceField;
  quote: string;
}

export interface AnswerParagraph {
  text: string;
  evidence: AnswerEvidence[];
}

export interface ChatAnswer {
  paragraphs: AnswerParagraph[];
}

// ---------------------------------------------------------------------------
// Gerçekler
// ---------------------------------------------------------------------------

export interface FactSourceItem {
  title: string;
  brandName: string | null;
  merchantName?: string | null;
  /** Kuruş. */
  minPrice: number | null;
  offerCount?: number | null;
  /**
   * Yurt dışı teklif (karar 0129): `minPrice` kurla çevrilmiş YAKLAŞIK TL'dir; kur yoksa `minPrice`
   * null olur ve fiyat verilmez. `fxDate` kur bülteni tarihidir.
   */
  foreignPrice?: { fxDate?: string | null } | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Katalog kartlarından ürün gerçekleri (en çok 8). Fiyat kartta gösterilenle AYNIDIR: kesin TRY
 * fiyat olduğu gibi, yurt dışı teklifte kurla çevrilmiş yaklaşık TL `price_approx` (+ biliniyorsa
 * `price_date`) ile. Fiyatı olmayan ürün çıkarılmaz; `price_try` null kalır.
 */
export function toResultFacts(items: readonly FactSourceItem[]): ResultFact[] {
  return items.slice(0, RESULT_FACT_LIMIT).map((item, index) => {
    const priced = item.minPrice !== null && item.minPrice > 0;
    const foreign = priced && item.foreignPrice ? item.foreignPrice : null;
    const date = foreign?.fxDate;
    return {
      id: `p${index + 1}`,
      title: item.title.slice(0, 160),
      brand: item.brandName?.trim() || null,
      store: item.merchantName?.trim() || null,
      price_try: priced ? Math.round((item.minPrice as number) / 100) : null,
      offer_count: item.offerCount ?? null,
      ...(foreign ? { price_approx: true as const } : {}),
      ...(typeof date === "string" && ISO_DATE.test(date) ? { price_date: date } : {}),
    };
  });
}

/**
 * Kullanıcı mesajı gösterilen sonuçlar hakkında bir soru gibi mi? Yalnızca bu durumda ürün
 * gerçekleri okunur ve modele eklenir (ek sorgu/maliyet yok). Bilinçli olarak dar: kaçan soru
 * normal akışa (arama/netleştirme) düşer.
 */
const RESULT_QUESTION_RE =
  /(?<![\p{L}\d])(?:hangisi|hangileri|fark(?:lar[ıi])?|kar[sş][ıi]la[sş]t[ıi]r\p{L}*|a[cç][ıi]kla\p{L}*|anlat\p{L}*|[oö]ner\p{L}*|tavsiye\p{L}*|daha iyi|daha uygun|aras[ıi]nda|bunlar\p{L}*|bu [uü]r[uü]nler\p{L}*|bu fiyat\p{L}*|fiyat\p{L}* g[oö]re s[ıi]rala\p{L}*|hangi ma[gğ]aza\p{L}*|kargo\p{L}*)(?![\p{L}\d])/iu;

export function looksLikeResultQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 4 || trimmed.length > 300) return false;
  return RESULT_QUESTION_RE.test(trimmed);
}

// ---------------------------------------------------------------------------
// Doğrulama
// ---------------------------------------------------------------------------

/** `cleanText` gibi ama satır sonlarını korur: Markdown liste ve tabloları satır ister. */
function cleanBlock(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value
    .split("\n")
    .map((line) => cleanText(line, max) ?? "")
    .join("\n")
    // Model basligi cumle sonuna yapistirirsa ("... var. ### Tablo") ham "###" gorunmesin.
    .replace(/([^\n#])[ \t]+(#{2,4} )/g, "$1\n\n$2")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text.length === 0) return null;
  return text.length > max ? text.slice(0, max).trimEnd() : text;
}

/** Denetimler biçim işaretleri olmadan çalışır ("1." liste numarası kanıtlanacak sayı değildir). */
function plainText(markdown: string): string {
  return markdown
    .replace(/^[ \t]*(?:#{1,6}|[-+*]|\d{1,2}[.)])[ \t]+/gm, "")
    .replace(/^[ \t]*\|?[ \t:|-]*-{3,}[ \t:|-]*$/gm, "")
    .replace(/\*|`|__/g, "");
}

/** Cümle, satır ve tablo hücresi sınırı: bir hücredeki "belirtilmemiş" komşusundaki iddiayı aklamaz. */
const SENTENCE_SPLIT_RE = /(?<=[.!?;])\s+|\s*[\n|]\s*/;

const TABLE_DIVIDER_RE = /^\|?[\s:|-]*-{3,}[\s:|-]*$/;

/** GFM tablolarını metinden ayırır: veri satırları hücre hücre, geri kalanı düz metin. */
function splitTables(text: string): { rows: string[][]; headers: string[]; rest: string } {
  const lines = text.split("\n").map((line) => line.trim());
  const rows: string[][] = [];
  const headers: string[] = [];
  const rest: string[] = [];
  let inTable = false;
  for (const line of lines) {
    if (line.includes("|") && TABLE_DIVIDER_RE.test(line)) {
      headers.push(rest.pop() ?? "");
      inTable = true;
    } else if (inTable && line.includes("|")) {
      rows.push(
        line
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((cell) => plainText(cell).trim()),
      );
    } else {
      inTable = false;
      rest.push(line);
    }
  }
  return { rows, headers, rest: rest.join("\n") };
}

/** Hücrede ürün verisi dışında geçebilen sözcükler (birim ve para). */
const CELL_UNIT_WORDS = new Set(["tl", "try", "w", "v", "kg", "dk", "adet", "teklif", "yaklasik"]);
const ABSENT_CELL_RE = /^(?:başlıkta )?(?:belirtilmemiş|bilinmiyor|bilgi yok)$|^[-–—]?$/;

/**
 * Tablo satırları gerçeklerin KENDİSİNE karşı doğrulanır (alıntı sayısından bağımsız): her satır
 * tek bir ürüne eşleşir (ilk hücrenin tüm sözcükleri o başlıkta); kalan hücrelerdeki her sözcük ve
 * sayı o ürünün başlık/marka/mağaza/fiyat/teklif verisindedir ya da hücre "belirtilmemiş"tir.
 */
function tableProblem(raw: string, facts: readonly ResultFact[]): string | null {
  const { rows, headers } = splitTables(raw);
  if (headers.some((header) => /\d/.test(header))) return "table_row_mismatch";
  let approx = false;
  for (const [first = "", ...cells] of rows) {
    const name = foldedWords(first);
    const owners = facts.filter((fact) => {
      const title = new Set(foldedWords(fact.title));
      return name.length > 0 && name.every((word) => title.has(word));
    });
    const owner = owners.length === 1 ? owners[0] : undefined;
    if (!owner) return "table_row_mismatch";
    const source = `${owner.title} ${owner.brand ?? ""} ${owner.store ?? ""}`;
    const words = new Set(foldedWords(source));
    const numbers = new Set(
      numericTokens(`${owner.title} ${owner.price_try ?? ""} ${owner.offer_count ?? ""}`),
    );
    for (const cell of cells) {
      if (ABSENT_CELL_RE.test(cell.toLocaleLowerCase("tr-TR"))) continue;
      for (const token of cell.split(/\s+/)) {
        if (/^[\d.,]+(?:tl|₺)?$/i.test(token)) {
          if (numericTokens(token).some((n) => !numbers.has(n))) return "table_row_mismatch";
          if (owner.price_approx && numericTokens(token)[0] === String(owner.price_try))
            approx = true;
        } else if (foldedWords(token).some((w) => !words.has(w) && !CELL_UNIT_WORDS.has(w))) {
          return "table_row_mismatch";
        }
      }
    }
  }
  return approx && !APPROX_WORD_RE.test(plainText(raw)) ? "approx_price_unlabelled" : null;
}

function fold(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/\s+/g, " ")
    .trim();
}

/** Metindeki sayı belirteçleri, binlik ayracı atılmış ("1.299" -> "1299"). */
function numericTokens(text: string): string[] {
  return (text.match(/\d[\d.,]*/g) ?? [])
    .map((token) => token.replace(/[^\d]/g, ""))
    .filter(Boolean);
}

function digitsOf(text: string): string {
  return text.replace(/[^\d]/g, "");
}

/** Doğrulanamayan kalite/performans/uyumluluk/pazarlama iddiaları (cümle metninde). */
const FORBIDDEN_STRONG_RE =
  /(?<![\p{L}\d])(?:en iyi|m[uü]kemmel\p{L}*|harika\p{L}*|ucuz\p{L}*|sat[ıi]n al\p{L}*|dupe|tavsiye ederim|kesinlikle|m[uü]thi[sş])(?![\p{L}\d])/iu;
const FORBIDDEN_TOPIC_RE =
  /(?<![\p{L}\d])(?:kalite\p{L}*|performans\p{L}*|h[ıi]zl[ıi]\p{L}*|yava[sş]\p{L}*|dayan[ıi]kl[ıi]\p{L}*|dayan[ıi]m\p{L}*|garanti\p{L}*|uyumlu\p{L}*|g[uü][cç]l[uü]\p{L}*|teknolojik\p{L}*|imkan\p{L}*|tasarlan\p{L}*|y[oö]nelik|ama[cç]l[ıi]|kullan[ıi]ma uygun|ideal\p{L}*|geli[sş]mi[sş]\p{L}*|kapsaml[ıi]\p{L}*|pratik|hitap|geni[sş] (?:[oö]zellik|depolama|kapasite|alan)\p{L}*|[oö]zellik set\p{L}*|kargo\p{L}*|vergi\p{L}*|kdv|g[uü]mr[uü]k\p{L}*|toplam (?:maliyet|tutar|bedel)\p{L}*|[uü]cretsiz\p{L}*|g[uü]ncel\p{L}*)(?![\p{L}\d])/iu;
/** Verinin YOKLUĞUNU söyleyen cümle ("başlıkta belirtilmemiş", "bilgi yok", "karşılaştıramıyorum"). */
const ABSENCE_RE =
  /(?<![\p{L}\d])(?:belirtilme(?:mi[sş]|yor|di)\p{L}*|(?:verilme|payla[sş][ıi]lma|sunulma|ifade edilme)(?:mi[sş]|yor|di)\p{L}*|yer al(?:m[ıi]yor|mad[ıi]|mamak)\p{L}*|bulunm(?:uyor|amak|ad[ıi])\p{L}*|bilgi(?:si)? yok\p{L}*|veri(?:si)? yok\p{L}*|mevcut de[gğ]il\p{L}*|k[ıi]yaslayam[ıi]yorum|de[gğ]erlendiremiyorum|kar[sş][ıi]la[sş]t[ıi]ram[ıi]yorum|s[oö]yleyemiyorum|bilmiyorum|olmayabil\p{L}*|bilinmiyor)(?![\p{L}\d])/iu;

/**
 * İnsan denetimi (15 Kas 2026 pilotu, 134 cevap) ile doğrulanan çıkarım kalıpları; her biri etiketli
 * kümede doğru cevap kaybettirmeden kritik hata yakaladı (karar 0212):
 * - ihtiyaç varsayan çerçeve: "daha hafif bir çözüm arıyorsanız", "… istersen", "… ihtiyacınız varsa"
 * - fiyat dışı karşılaştırma: "daha hafif/sade/…" (fiyat, teklif ve sayı karşılaştırması serbest)
 * - üretim amacı/etki: "… için üretilmiş", "özel üretilmiş", "geliştirilmiştir", "gereksinimlerini
 *   karşılamak", "yardımcı olabilir", "kişiselleştirmek", "oyun deneyimi"
 * - yetenek: "eşleşebilen", "yönetebilen" (başlıkta yazmayan işlev)
 * - öznel sınıflama: "orta segment", "klasik bir seçenek", "değerlendirebileceğiniz"
 * Konu iddiaları gibi, yalnız verinin yokluğunu söyleyen yan cümlede serbesttir.
 */
const FORBIDDEN_INFERENCE_RE =
  /(?<![\p{L}\d])(?:ar[ıi]yorsan\p{L}*|istersen\p{L}*|istiyorsan\p{L}*|d[uü][sş][uü]n[uü]yorsan\p{L}*|ihtiya[cç]\p{L}* varsa|daha (?!uygun fiyat|d[uü][sş][uü]k|y[uü]ksek|pahal[ıi]|fazla|az(?![\p{L}\d])|[cç]ok(?![\p{L}\d]))\p{L}+|i[cç]in [uü]retil\p{L}*|[oö]zel [uü]retil\p{L}*|geli[sş]tiril\p{L}*|gereksinim\p{L}*|ki[sş]iselle[sş]tir\p{L}*|yard[ıi]mc[ıi] ol\p{L}*|deneyim\p{L}*|segment\p{L}*|klasik bir se[cç]enek|de[gğ]erlendirebilece\p{L}*|\p{L}{3,}[ae]bilen)(?![\p{L}\d])/iu;
/**
 * Modele verilmeyen kaynaklar: yalnız başlık, marka, mağaza, fiyat ve teklif sayısı verilir. "Ürün
 * açıklamalarında … yok" demek, okunmamış bir kaynak hakkında iddiadır; yokluk cümlesinde de yasak.
 */
const NONEXISTENT_SOURCE_RE = /(?<![\p{L}\d])a[cç][ıi]klama(?:lar)?[ıi]nda(?![\p{L}\d])/iu;

/** Yaklaşık (kurla çevrilmiş) tutarı veren paragrafın taşıması gereken ifade. */
const APPROX_WORD_RE =
  /(?<![\p{L}\d])(?:yakla[sş][ıi]k\p{L}*|civar\p{L}*|tahmini|kur\p{L}* [cç]evril\p{L}*)(?![\p{L}\d])/iu;

/**
 * Kısmi kapsam bildiren sözcükler: "diğer ürünlerin başlığında X yok" doğru olabilir; yanlış
 * yokluk denetimi yalnız TÜM ürünler için "yok" diyen cümlelere uygulanır.
 */
const PARTIAL_SCOPE_RE =
  /(?<![\p{L}\d])(?:di[gğ]er\p{L}*|baz[ıi]\p{L}*|yaln[ıi]z\p{L}*|sadece|d[ıi][sş][ıi]nda\p{L}*|haricinde|geri kalan\p{L}*)(?![\p{L}\d])/iu;

/**
 * Başlıkta Türkçe ve İngilizce yazılabilen malzeme terimleri (küçük, genel bir sözlük; Faz 8 yapılandırılmış
 * öznitelikleri gelene kadar). Her satır aynı malzemenin takma adlarıdır (katlanmış, kök).
 */
const MATERIAL_ALIASES: readonly (readonly string[])[] = [
  ["pamuk", "cotton"],
  ["keten", "linen"],
  ["silikon", "silicone", "tpr"],
  ["celik", "steel", "stainless", "paslanmaz"],
  ["deri", "leather"],
  ["naylon", "nylon"],
  ["polyester"],
  ["plastik", "plastic"],
  ["ahsap", "wood", "wooden"],
  ["cam", "glass"],
  ["aluminyum", "aluminum", "aluminium", "alüminyum"],
];

function foldedWords(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\d]+/u)
    .filter(Boolean);
}

/**
 * "Hiçbir ürünün başlığında X yok" iken X bir başlıkta VARSA cevap yanlıştır (insan denetimi: "Cotton"
 * varken "pamuklu yok", "iPhone … 16" varken "iPhone 16 ifadesi yok"). İki dar sinyal: (1) malzeme
 * sözlüğündeki bir terim, (2) iki+ haneli sayı (model/seri numarası). Kısmi kapsamlı cümleye uygulanmaz.
 */
const LOWEST_CLAIM_RE =
  /(?<![\p{L}\d])en (?:uygun fiyatl\p{L}*|d[uü][sş][uü]k(?: fiyatl\p{L}*)?|ucuz\p{L}*)(?![\p{L}\d])/iu;
const HIGHEST_CLAIM_RE =
  /(?<![\p{L}\d])en (?:y[uü]ksek(?: fiyatl\p{L}*)?|pahal[ıi]\p{L}*)(?![\p{L}\d])/iu;

/**
 * "En uygun fiyatlı / en düşük / en yüksek" iddiası, cümledeki fiyatlardan biri gerçeklerdeki gerçek
 * en düşük/en yüksek fiyat DEĞİLSE yanlıştır (ör. 1099 TL'ye "en uygun" derken listede 149 TL var).
 * Yalnız kapsamsız cümleye uygulanır: bir mağaza adı ya da "mağaza" sözcüğü geçen cümle (kapsamlı
 * iddia: "Trendyol'daki ürünler arasında en düşük") ve cümlede hiç gerçek fiyat yoksa denetlenmez.
 */
function wrongSuperlative(text: string, facts: readonly ResultFact[]): boolean {
  const prices = facts.map((fact) => fact.price_try).filter((p): p is number => p !== null);
  if (prices.length < 2) return false;
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const stores = facts
    .map((fact) => fact.store?.toLocaleLowerCase("tr-TR"))
    .filter((store): store is string => Boolean(store));
  for (const clause of text.split(SENTENCE_SPLIT_RE)) {
    const low = clause.toLocaleLowerCase("tr-TR");
    if (low.includes("mağaza") || stores.some((store) => low.includes(store))) continue;
    const quoted = [...new Set(numericTokens(clause).map(Number))].filter((n) =>
      prices.includes(n),
    );
    if (quoted.length === 0) continue;
    if (LOWEST_CLAIM_RE.test(low) && !quoted.includes(min)) return true;
    if (HIGHEST_CLAIM_RE.test(low) && !quoted.includes(max)) return true;
  }
  return false;
}

function falseAbsence(text: string, facts: readonly ResultFact[]): boolean {
  if (facts.length === 0) return false;
  const titleWords = facts.map((fact) => foldedWords(fact.title));
  const titleTokens = facts.map((fact) => numericTokens(fact.title));
  for (const clause of text.split(SENTENCE_SPLIT_RE)) {
    if (!ABSENCE_RE.test(clause) || PARTIAL_SCOPE_RE.test(clause)) continue;
    const words = foldedWords(clause);
    for (const group of MATERIAL_ALIASES) {
      const mentioned = words.some((word) => group.some((alias) => word.startsWith(fold(alias))));
      if (!mentioned) continue;
      const inTitle = titleWords.some((tw) =>
        tw.some((word) => group.some((alias) => word.startsWith(fold(alias)))),
      );
      if (inTitle) return true;
    }
    // Yalnız başlı başına duran sayı ("iPhone 16"); ürün adının parçası ("LP40", "520BT") sayılmaz.
    for (const word of clause.split(/\s+/)) {
      const token = word.replace(/[.,;:!?'")(]+$/g, "");
      if (/^\d{2,}$/.test(token) && titleTokens.some((tokens) => tokens.includes(token)))
        return true;
    }
  }
  return false;
}

/**
 * Güçlü iddialar (üstünlük/pazarlama) HER cümlede yasak. Konu iddiaları (kalite/performans/hız/
 * dayanıklılık/garanti/uyumluluk) yalnız verinin yokluğunu söyleyen cümlede serbest: "başlıkta
 * dayanıklılık bilgisi belirtilmemiş" dürüst cevaptır; olumlu iddia olarak yazılırsa yasak.
 */
function forbiddenClaim(rawText: string): boolean {
  // Türkçe küçük harf: "İhtiyacınız" -> "ihtiyacınız" (normal /i bayrağı İ'yi eşlemez).
  const text = rawText.toLocaleLowerCase("tr-TR");
  if (FORBIDDEN_STRONG_RE.test(text) || NONEXISTENT_SOURCE_RE.test(text)) return true;
  return text
    .split(/(?<=[.!?;,])\s+|\s*[\n|]\s*|\s+(?:ancak|ama|fakat|oysa)\s+/i)
    .some(
      (clause) =>
        (FORBIDDEN_TOPIC_RE.test(clause) || FORBIDDEN_INFERENCE_RE.test(clause)) &&
        !ABSENCE_RE.test(clause),
    );
}

const ALL_CAPS_RE = /(?<![\p{L}])[A-ZÇĞİÖŞÜ]{5,}(?![\p{L}])/gu;

/**
 * Bağırma (TÜMÜ BÜYÜK HARF) yasağı ürün adındaki büyük harfli sözcükleri (NVIDIA, WUXGA, IDEAPAD)
 * kapsamaz: sözcük gösterilen ürünlerin başlık/marka/mağazasında AYNEN geçiyorsa serbesttir.
 */
function shoutsBeyondProductNames(text: string, facts: readonly ResultFact[]): boolean {
  const names = facts.map((fact) => `${fact.title} ${fact.brand ?? ""} ${fact.store ?? ""}`);
  for (const match of text.matchAll(ALL_CAPS_RE)) {
    const word = match[0];
    const named = names.some((name) => name.includes(word));
    if (!named) return true;
  }
  return false;
}

function quoteMatches(fact: ResultFact, field: EvidenceField, quote: string): boolean {
  if (quote.length < QUOTE_MIN || quote.length > QUOTE_MAX) return false;
  switch (field) {
    case "title":
      return quote.length >= 3 && fold(fact.title).includes(fold(quote));
    case "brand":
      return fact.brand !== null && quote.length >= 2 && fold(fact.brand).includes(fold(quote));
    case "store":
      return fact.store !== null && quote.length >= 2 && fold(fact.store).includes(fold(quote));
    case "price":
      return fact.price_try !== null && digitsOf(quote) === String(fact.price_try);
    case "offer_count":
      return fact.offer_count !== null && digitsOf(quote) === String(fact.offer_count);
  }
}

function parseEvidence(raw: unknown): AnswerEvidence | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const item = typeof record.item === "string" ? record.item.trim() : "";
  const field = record.field;
  const quote = cleanText(record.quote, QUOTE_MAX);
  if (!/^p[1-8]$/.test(item)) return null;
  if (!EVIDENCE_FIELDS.includes(field as EvidenceField)) return null;
  if (quote === null) return null;
  return { item, field: field as EvidenceField, quote };
}

/** Şema biçimini kontrol eder (kimlik/alıntı doğruluğu `validateAnswer`da). Geçersizse `null`. */
export function parseAnswer(raw: unknown): ChatAnswer | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const list = (raw as Record<string, unknown>).paragraphs;
  if (!Array.isArray(list) || list.length === 0 || list.length > ANSWER_MAX_PARAGRAPHS + 2) {
    return null;
  }
  const paragraphs: AnswerParagraph[] = [];
  for (const entry of list) {
    if (typeof entry !== "object" || entry === null) return null;
    const record = entry as Record<string, unknown>;
    const text = cleanBlock(record.text, BLOCK_MAX + 200);
    const rawEvidence = Array.isArray(record.evidence) ? record.evidence : [];
    if (text === null) return null;
    const evidence = rawEvidence
      .slice(0, ANSWER_MAX_EVIDENCE + 4)
      .map(parseEvidence)
      .filter((e): e is AnswerEvidence => e !== null);
    paragraphs.push({ text, evidence });
  }
  return { paragraphs };
}

export interface AnswerVerdict {
  /** Doğrulanan paragraflar (en çok 3); boşsa cevap kullanılamaz. */
  answer: ChatAnswer | null;
  /** Atılan paragraf nedenleri (sabit kod; metin değil). */
  rejected: string[];
}

function paragraphProblem(
  paragraph: AnswerParagraph,
  facts: ReadonlyMap<string, ResultFact>,
  userNumbers: ReadonlySet<string> = new Set(),
  allFacts: readonly ResultFact[] = [],
) {
  const raw = paragraph.text;
  const max = raw.includes("\n") ? BLOCK_MAX : PARAGRAPH_MAX;
  if (raw.length < PARAGRAPH_MIN || raw.length > max) return "length";
  const text = plainText(raw);
  if (forbiddenClaim(text)) return "forbidden_claim";
  // Ürün kimlikleri (p1..p8) yalnız model ile sunucu arasındadır; kullanıcıya görünmez.
  if (/(?<![\p{L}\d])p[1-8](?![\p{L}\d])/u.test(text)) return "internal_id";
  if (shoutsBeyondProductNames(text, allFacts.length > 0 ? allFacts : [...facts.values()])) {
    return "all_caps";
  }
  if (/https?:\/\/|www\.|\]\(|<\/?[a-z]/i.test(raw)) return "url";
  const evidence = paragraph.evidence.slice(0, ANSWER_MAX_EVIDENCE);
  if (evidence.length === 0) return "no_evidence";
  for (const item of evidence) {
    const fact = facts.get(item.item);
    if (!fact) return "unknown_item";
    if (!quoteMatches(fact, item.field, item.quote)) return "quote_mismatch";
  }
  // Kurla çevrilmiş (yaklaşık) fiyat KESİN fiyat gibi sunulamaz: tutarı veren paragraf bunun yaklaşık
  // olduğunu söylemelidir. Kargo/vergi/toplam maliyet ayrıca `forbiddenClaim` ile yasaktır.
  const citesApproxPrice = evidence.some(
    (e) => e.field === "price" && facts.get(e.item)?.price_approx === true,
  );
  if (citesApproxPrice && !APPROX_WORD_RE.test(text)) return "approx_price_unlabelled";
  const table = tableProblem(raw, allFacts);
  if (table !== null) return table;
  if (falseAbsence(text, allFacts)) return "false_absence";
  if (wrongSuperlative(text, allFacts)) return "wrong_superlative";
  // Rakamlı her sözcük bu paragrafın bir alıntısında geçmeli (uydurma sayı/özellik engeli): sayı
  // BELİRTEÇLERİ eşleşir (alt dize değil): "12" metinde, alıntıda yalnız "1299" varsa reddedilir.
  // Fiyat/teklif iddiaları ("849 TL") yalnız o alıntılarla ya da kullanıcının kendi sayısıyla
  // desteklenir. Diğer sayılar (model adı "Power Bank 3", "5000mAh") alıntılanan ürünün BAŞLIĞINDA
  // da geçebilir. "(p2)" gibi ürün kimlikleri sayı değildir.
  const strict = new Set([
    ...evidence
      .filter((e) => e.field === "price" || e.field === "offer_count")
      .flatMap((e) => numericTokens(e.quote)),
    ...userNumbers,
  ]);
  const loose = new Set([
    ...strict,
    ...evidence.flatMap((e) => numericTokens(e.quote)),
    ...evidence.flatMap((e) => {
      const fact = facts.get(e.item);
      // Fiyat tarihi yalnız VERİLDİYSE söylenebilir (uydurma tarih sayı denetiminden geçemez).
      return numericTokens(
        `${fact?.title ?? ""} ${fact?.brand ?? ""} ${fact?.store ?? ""} ${fact?.price_date ?? ""}`,
      );
    }),
  ]);
  // Tablo veri satırları yukarıda satır satır doğrulandı; alıntı kuralı düz metne uygulanır.
  const words = plainText(splitTables(raw).rest).split(/\s+/);
  for (const [index, word] of words.entries()) {
    if (!/\d/.test(word) || /^\(?p[1-8]\)?[.,;:]?$/i.test(word)) continue;
    const next = words[index + 1] ?? "";
    const isMoney = /(?:TL|₺)[.,;:)]*$/i.test(word) || /^(?:TL|₺|lira)/i.test(next);
    const allowed = isMoney ? strict : loose;
    if (numericTokens(word).some((token) => !allowed.has(token))) return "unevidenced_number";
  }
  return null;
}

/**
 * Model cevabını gerçeklere karşı doğrular: geçen paragraflar korunur (en çok 3), kalanlar atılır.
 * `answer: null` ise hiçbir paragraf güvenli değildir ve model cevabı kullanıcıya GÖSTERİLMEZ.
 */
export function validateAnswer(
  raw: unknown,
  facts: readonly ResultFact[],
  context: { question?: string } = {},
): AnswerVerdict {
  const parsed = parseAnswer(raw);
  if (parsed === null) return { answer: null, rejected: ["schema"] };
  const byId = new Map(facts.map((fact) => [fact.id, fact]));
  const userNumbers = new Set(numericTokens(context.question ?? ""));
  const kept: AnswerParagraph[] = [];
  const rejected: string[] = [];
  for (const paragraph of parsed.paragraphs) {
    const problem = paragraphProblem(paragraph, byId, userNumbers, facts);
    const length = kept.reduce((sum, p) => sum + p.text.length + 2, paragraph.text.length);
    if (problem === null && kept.length < ANSWER_MAX_PARAGRAPHS && length <= ANSWER_MAX_CHARS) {
      kept.push({ ...paragraph, evidence: paragraph.evidence.slice(0, ANSWER_MAX_EVIDENCE) });
    } else {
      rejected.push(problem ?? "limit");
      // Atılan bloğu tanıtan "şu şekildedir:" cümlesi havada kalmasın.
      if (kept.at(-1)?.text.endsWith(":")) kept.pop();
    }
  }
  return { answer: kept.length > 0 ? { paragraphs: kept } : null, rejected };
}

/** Tanı (değerlendirme/denetim): her ham paragraf, kendi red nedeni ve delilsiz sayılarıyla. */
export interface ParagraphInspection {
  paragraph: AnswerParagraph;
  /** `null` = geçti. */
  problem: string | null;
  /** `unevidenced_number` için metinde olup hiçbir alıntıda bulunmayan sayı belirteçleri. */
  unevidencedNumbers: string[];
}

/**
 * Doğrulama kararını DEĞİŞTİRMEZ; `validateAnswer` ile aynı kuralları uygular ama atılan paragrafın
 * ham metnini ve nedenini korur. Yalnız ölçüm/denetim araçları için (kullanıcıya gösterilmez).
 */
export function inspectAnswer(
  raw: unknown,
  facts: readonly ResultFact[],
  context: { question?: string } = {},
): ParagraphInspection[] | null {
  const parsed = parseAnswer(raw);
  if (parsed === null) return null;
  const byId = new Map(facts.map((fact) => [fact.id, fact]));
  const userNumbers = new Set(numericTokens(context.question ?? ""));
  return parsed.paragraphs.map((paragraph) => {
    const problem = paragraphProblem(paragraph, byId, userNumbers, facts);
    const cited = paragraph.evidence.slice(0, ANSWER_MAX_EVIDENCE);
    const allowed = new Set([
      ...userNumbers,
      ...cited.flatMap((e) => numericTokens(e.quote)),
      ...cited.flatMap((e) => numericTokens(byId.get(e.item)?.title ?? "")),
    ]);
    const unevidencedNumbers =
      problem === "unevidenced_number"
        ? paragraph.text
            .split(/\s+/)
            .flatMap((word) => (/\d/.test(word) ? numericTokens(word) : []))
            .filter((token) => !allowed.has(token))
        : [];
    return { paragraph, problem, unevidencedNumbers };
  });
}

/** Kullanıcıya gösterilen metin: doğrulanan paragraflar boş satırla ayrılır. */
export function answerText(answer: ChatAnswer): string {
  return answer.paragraphs.map((p) => p.text).join("\n\n");
}

/**
 * Model cevabı kullanılamadığında MODELSİZ yedek (karar 0201 ile aynı olgusal özet). Gerçek yoksa
 * dürüst bir "yapamadım" cümlesi; hiçbir durumda uydurma içerik yok.
 */
export function fallbackAnswerText(facts: readonly ResultFact[], seed: string): string {
  const summary = buildResultCommentary(
    facts.map((fact) => ({
      minPrice: fact.price_try === null ? null : fact.price_try * 100,
      brandName: fact.brand,
      merchantName: fact.store,
    })),
    { seed },
  );
  if (summary === null) {
    return "Bu ürünleri şu an güvenle karşılaştıramadım. Mağaza ve fiyat bilgilerini kartlardan inceleyebilirsin.";
  }
  // Kurla çevrilmiş tutarlar yaklaşıktır; özet bunu söylemeden fiyat aralığı vermez.
  const approx = facts.some((fact) => fact.price_approx === true && fact.price_try !== null)
    ? " Yurt dışı mağaza fiyatları kurla çevrilmiş yaklaşık TL tutarlarıdır."
    : "";
  // Özet yalnız modele verilen gerçeklerin (en çok 8 ürün) istatistiğidir; kullanıcının gördüğü bütün
  // liste değildir. Kapsam söylenmezse "en düşük fiyat" tüm sonuçlar için iddia gibi okunur.
  return `Ürünleri karşılaştırmalı yorumlayamadım; elimdeki ${facts.length} ürüne göre özet: ${summary.sentences.join(" ")}${approx}`;
}
