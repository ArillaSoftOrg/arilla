/**
 * Genel rehber sozlesmesi ve dogrulayici (karar 0308). SAF: DB/ag/model yok.
 *
 * Director cagrisi (yorumlayici ile AYNI cagri) cevabin yaninda `guidance` parcalari yazabilir: kullanicinin
 * ihtiyacina gore genel satin alma / teknik bilgi. Marka, teknoloji, model adi, rakam ve birim genel bilgide
 * SERBESTTIR; yasak kelime listesi yoktur. Yasak olan, gosterilen ya da katalogdaki belirli bir urune/teklife
 * baglanan DOGRULANMAMIS iddiadir ve degisken (fiyat, tarih) bilgidir.
 *
 * Modelin kendi etiketi (`kind`) TEK BASINA yeterli degildir: sunucu parcayi bagimsiz siniflandirir
 * (urun kimligi, gosterilen baslikla ortusme, TL tutari, acik tarih/yil). Etiket ile sunucu sonucu celisirse
 * parca daha siki sinifa alinir ve gosterilmez. Gecen parca yayinlanir; dusen parca yalniz kendisini dusurur.
 */

export const GUIDANCE_KINDS = ["general", "about_shown", "volatile", "high_stakes"] as const;
export type GuidanceKind = (typeof GUIDANCE_KINDS)[number];

export const GUIDANCE_MAX_SEGMENTS = 4;
export const GUIDANCE_SEGMENT_MAX = 1_000;
export const GUIDANCE_TOTAL_MAX = 2_600;
/** Rehber acikken cikis belirteci tavani (niyet-yalniz 768); minimum kelime yoktur. */
export const GUIDANCE_MAX_OUTPUT_TOKENS = 2_400;

type Env = Readonly<Record<string, string | undefined>>;

/**
 * `CHAT_GUIDANCE=on` VE kullanici `CHAT_GUIDANCE_USERS` listesinde (`*` = herkes, karar 0328).
 * Liste yoksa kapali.
 */
export function isChatGuidanceEnabled(userId: number, env: Env = process.env): boolean {
  if (env.CHAT_GUIDANCE?.trim() !== "on") return false;
  const list = (env.CHAT_GUIDANCE_USERS ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return list.includes("*") || list.includes(String(userId));
}

const GUIDANCE_SEARCH_LINE =
  "Arama bu turda da yapılır; bu yüzden netleştirme sorusu zorunlu değildir. Yalnız cevabı sonuçları gerçekten değiştirecek ve genel bilgi karar için yetmiyorsa soru sor; yeterince anlaşıldıysa soru sorma.";
/** Karar 0344: arama her turda yapılmaz; `reply` turunda rehber cevabın gövdesidir. */
const GUIDANCE_NEED_LINE =
  "Arama yapılan turda netleştirme sorusu zorunlu değildir: yalnız cevabı sonuçları gerçekten değiştirecek ve genel bilgi karar için yetmiyorsa soru sor. Arama yapılmayan (reply) bilgi turunda guidance, message'taki kısa cevabın gövdesidir: soruyu eksiksiz açıkla, message'ı tekrar etme. conversation ve unsupported niyetinde guidance boş liste olsun.";

export const GUIDANCE_INSTRUCTIONS = [
  "guidance (çıktının kök alanı): kullanıcının karar vermesine doğrudan yarayan GENEL alışveriş ve teknik bilgi parçaları. Boş liste geçerlidir. Kullanıcı yalnız bir ürün türü yazsa bile, o türü seçerken neye bakılacağını, kavramların gerçekte ne anlama geldiğini, teknolojiler/türler arasındaki farkları ve hangi kullanım durumunda hangi tercihin neden daha uygun olduğunu kullanıcı istemeden de açıkla. Gerektiğinde teknolojileri karşılaştır, bir ölçütün neden önemli ya da önemsiz olduğunu gerekçelendir. Bir ölçütü yalnız adıyla sayma: neden önemli olduğunu, hangi kullanım durumunda tercihin değiştiğini ve neyi feda ettiğini açıkla; bir parça tek bir fikri gerekçesiyle işlesin. Derinliği sen belirle: basit bir ihtiyaçta kısa, kararı gerçekten etkileyen bir konuda ayrıntılı ol; sabit madde sayısı ya da kalıp yoktur. 'Kaliteli seç', 'ihtiyacına uygun olanı al' gibi her ürüne uyan yüzeysel cümleler değer katmaz; yazma.",
  "Her parça {kind, text}: kind=general (kategori/teknoloji/seçim ölçütü; marka, teknoloji adı, model ailesi, rakam ve birimleri GENEL bilgi olarak kullanabilirsin), about_shown (katalogda gösterilen ya da gösterilecek belirli bir ürün/teklif hakkında; BUNU YAZMA, ürünleri sen görmedin), volatile (güncel fiyat, stok, kampanya, tarih, yeni çıkan model, mevzuat gibi değişken bilgi), high_stakes (sağlık, güvenlik, hukuk, çocuk/hayvan güvenliği gibi yanlışın zarar verdiği bilgi). Yalnız general parçalar gösterilir; kind etiketini dürüst ver, sunucu bağımsız denetler.",
  "DOĞRULUK: yalnız emin olduğun bilgiyi yaz. Tek bir nominal değer (kapasite, güç, çözünürlük, hız gibi) gerçek performansı ya da sonucu tek başına belirlemiyorsa bunu açıkça söyle ve sonucu etkileyen diğer etkenleri belirt. Kesin çarpan, oran ya da eşik ('en az X kat', 'Y yeter') verme; bunun yerine sonucu hangi etkenlerin değiştirdiğini ve değerin neye bağlı olduğunu anlat. Kullanıcının cihazını ya da durumunu bilmeden onun için kesin sonuç çıkarma. Emin olmadığın rakamı yazma; tipik aralık verirsen koşulunu ve yaklaşık olduğunu belirt.",
  "Katalogdaki ürün, fiyat, stok ya da mağaza hakkında hiçbir şey söyleme; kimlik (p1) ya da bağlantı yazma. Genel bilgiyi belirli bir ürünün doğrulanmış özelliği gibi sunma. Doğal, akıcı Türkçe. Kullanıcıya (message ve guidance dahil) tüm cevap boyunca yalnız 'sen' diye hitap et; 'siz', '-sınız', '-iniz' biçimlerini hiç kullanma. earlier_guidance kullanıcıya ZATEN verilmiş bilgidir: aynı bilgiyi ya da başka sözlerle özünü tekrarlama. Konuşma yeni bir noktaya geldiyse (bütçe, tercih, kullanım durumu) rehber o yeni noktaya özgü olsun; yeni bir şey katmıyorsan boş liste ver. Kullanıcı açıkça kısa cevap ya da yalnız ürün istediyse boş liste ver.",
  GUIDANCE_SEARCH_LINE,
].join("\n");

export const GUIDANCE_NEED_INSTRUCTIONS = GUIDANCE_INSTRUCTIONS.replace(
  GUIDANCE_SEARCH_LINE,
  GUIDANCE_NEED_LINE,
);

/** Kok alani `guidance` olan sema genisletmesi (secondaryTerms ile ayni desen). */
export function withGuidance<T extends object>(schema: T): T {
  const copy = structuredClone(schema) as {
    required?: string[];
    properties?: Record<string, unknown>;
  };
  if (copy.properties) {
    copy.required = [...(copy.required ?? []), "guidance"];
    copy.properties.guidance = {
      type: "array",
      maxItems: GUIDANCE_MAX_SEGMENTS + 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "text"],
        properties: {
          kind: { type: "string", enum: [...GUIDANCE_KINDS] },
          text: { type: "string", maxLength: GUIDANCE_SEGMENT_MAX + 100 },
        },
      },
    };
  }
  return copy as T;
}

export interface RawGuidanceSegment {
  kind: GuidanceKind;
  text: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Model ciktisinin kokunden ham parcalar; bicim bozuksa bos. Asla firlatmaz. */
export function parseGuidance(raw: unknown): RawGuidanceSegment[] {
  if (!isRecord(raw) || !Array.isArray(raw.guidance)) return [];
  const out: RawGuidanceSegment[] = [];
  for (const item of raw.guidance.slice(0, GUIDANCE_MAX_SEGMENTS + 1)) {
    if (!isRecord(item) || typeof item.text !== "string") continue;
    const kind = (GUIDANCE_KINDS as readonly string[]).includes(item.kind as string)
      ? (item.kind as GuidanceKind)
      : "high_stakes"; // bilinmeyen etiket en siki sinifa sayilir
    out.push({ kind, text: item.text });
  }
  return out;
}

export type GuidanceRejection =
  | "label_not_general"
  | "empty_or_long"
  | "markup_or_link"
  | "internal_id"
  | "shown_product_overlap"
  | "price_amount"
  | "explicit_date"
  | "ui_rule"
  | "total_limit";

/** Dogrulayicinin baglami: gosterilen urun basliklari (varsa) ve kullanici mesaji. */
export interface GuidanceContext {
  /** Bu turda/gorulen turda kullaniciya gosterilen ya da modele verilen urun basliklari. */
  shownTitles: readonly string[];
  /** Kullanicinin arama metni: kategori sozcukleri urune atif sayilmaz (yanlis ret onlemi). */
  query?: string;
  /** Gosterilen urunlerin markalari (varsa): marka + bitisik baslik sozcugu urune atif sayilir. */
  brands?: readonly string[];
}

export interface GuidanceResult {
  segments: string[];
  rejected: GuidanceRejection[];
  /** Resmi hitaplı ("siz") GOSTERILEN parca sayisi: parca dusurulmez, yalniz izlenir (karar 0308 ek 2). */
  formalAddress: number;
  /** Dusurulen parcalar (metin + neden): yanlis ret olcumu icin; kullaniciya gosterilmez, saklanmaz. */
  dropped: { text: string; reason: GuidanceRejection }[];
}

function fold(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u");
}

function words(text: string): string[] {
  return fold(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Arayuz kurallari (0302 ile ayni): yasak sozcukler ve TUMU BUYUK HARF. Yeni liste degildir. */
const UI_BANNED_RE =
  /(?<![\p{L}\d])(?:sat[ıi]n al\p{L}*|dupe|ucuz\p{L}*|m[uü]kemmel\p{L}*|kesinlikle|tavsiye ederim)(?![\p{L}\d])/iu;

function allCaps(text: string): boolean {
  const letters = [...text].filter((c) => /\p{L}/u.test(c));
  return letters.length >= 12 && letters.every((c) => c === c.toLocaleUpperCase("tr-TR"));
}

/** TL tutari: sayi + para birimi (YAPISAL: sozcuk listesi degil). */
const PRICE_RE = /(?:₺\s?\d|\d[\d.,]*\s?(?:₺|tl\b|try\b|lira\b))/iu;
/** Acik yil/tarih (2023+): degisken bilgi isaretidir. */
const YEAR_RE = /(?<![\d.,])(?:20(?:2[3-9]|[3-9]\d))(?![\d])/;

/**
 * Parca gosterilen bir urune ATIF yapiyor mu? Yalniz AYIRT EDICI ortusme sayilir (karar 0308 ek 2): kategori
 * ve dogal Turkce ikilileri ("ekran boyutu", "robot supurge") basliklarda da gecer ve genel bilgide dogaldir;
 * onlari yakalamak gecerli rehberi yanlis reddeder (gercek-model olcumu: denetci "yanlis ret" buldu). Sayilanlar:
 *  - >=5 karakterli harf+rakam model kodu (baslikta gecen),
 *  - rakam iceren ardisik iki sozcuk (model/olcu: "s10t robot", "43 inc"), sorguda yoksa,
 *  - bilinen marka + bitisik baslik sozcugu ("xiaomi robot"), sorguda yoksa,
 *  - sorgunun cogunlugunu icermeyen ardisik uc sozcuk.
 */
function isModelCode(word: string): boolean {
  return (
    (word.length >= 5 && /^[a-z]/.test(word) && /\d/.test(word)) || /^[a-z]{1,3}\d{1,4}$/.test(word)
  );
}

function overlapsShownTitle(
  text: string,
  titles: readonly string[],
  queryText: string | undefined,
  brands: readonly string[],
): boolean {
  const body = words(text);
  if (body.length === 0 || titles.length === 0) return false;
  const joined = ` ${body.join(" ")} `;
  const bodySet = new Set(body);
  const queryWords = new Set(words(queryText ?? ""));
  const brandSet = new Set(brands.flatMap((brand) => words(brand)).filter((w) => w.length >= 3));
  for (const title of titles) {
    const tw = words(title);
    for (const word of tw) {
      // Model kodu: >=5 harf+rakam, YA DA harfle başlayan kısa kod ("s10", "h40", "x200"). Rakamla başlayan
      // ölçü/birimler ("120hz", "20000mah", "4k") genel bilgide doğaldır, ürüne atıf sayılmaz.
      if (isModelCode(word) && bodySet.has(word) && !queryWords.has(word)) {
        return true;
      }
    }
    for (let i = 0; i + 1 < tw.length; i++) {
      const a = tw[i] as string;
      const b = tw[i + 1] as string;
      if (a.length < 2 || b.length < 2) continue;
      if (!joined.includes(` ${a} ${b} `)) continue;
      if (queryWords.has(a) && queryWords.has(b)) continue;
      if (isModelCode(a) || isModelCode(b)) return true;
      if (brandSet.has(a) || brandSet.has(b)) return true;
      const c = tw[i + 2];
      if (c && c.length >= 3 && joined.includes(` ${a} ${b} ${c} `)) {
        const inQuery = [a, b, c].filter((w) => queryWords.has(w)).length;
        if (inQuery * 3 < 2 * 3) return true;
      }
    }
  }
  return false;
}

/**
 * Resmi hitap ("siz", "-siniz", "-iniz"): arayuzde kullaniciya "sen" denir; ayni cevapta karisim olmaz.
 * Yasak kelime listesi degil, bicim tutarliligi kontroludur.
 */
const FORMAL_ADDRESS_RE =
  /(?<![\p{L}])(?:siz|sizin|size|sizi|sizce|sizde|sizden)(?![\p{L}])|\p{L}{2,}(?:s[ıiuüae]n[ıiuü]z|[ıiuü]n[ıiuü]z|lar[ıi]n[ıi]z|ler[ıi]n[ıi]z)(?![\p{L}])/iu;

export function usesFormalAddress(text: string): boolean {
  return FORMAL_ADDRESS_RE.test(text);
}

/** Tek parca icin sunucunun BAGIMSIZ karari; null = gecer. */
export function classifyGuidanceText(text: string, ctx: GuidanceContext): GuidanceRejection | null {
  if (text.length < 8 || text.length > GUIDANCE_SEGMENT_MAX) return "empty_or_long";
  if (/https?:\/\/|www\.|<[a-z/]/i.test(text)) return "markup_or_link";
  if (/(?<![\p{L}\d])p\d{1,2}(?![\p{L}\d])/iu.test(text)) return "internal_id";
  if (PRICE_RE.test(text)) return "price_amount";
  if (YEAR_RE.test(text)) return "explicit_date";
  if (overlapsShownTitle(text, ctx.shownTitles, ctx.query, ctx.brands ?? []))
    return "shown_product_overlap";
  if (UI_BANNED_RE.test(text) || allCaps(text)) return "ui_rule";
  return null;
}

/**
 * Ham parcalari dogrular. Yalniz `general` etiketli VE sunucu denetiminden gecen parcalar kalir.
 * Hicbiri gecmezse bos doner (modelsiz yedek aynen calisir).
 */
export function validateGuidance(
  raw: readonly RawGuidanceSegment[],
  ctx: GuidanceContext,
): GuidanceResult {
  const segments: string[] = [];
  const rejected: GuidanceRejection[] = [];
  const dropped: { text: string; reason: GuidanceRejection }[] = [];
  let total = 0;
  for (const part of raw) {
    if (part.kind !== "general") {
      rejected.push("label_not_general");
      dropped.push({ text: part.text, reason: "label_not_general" });
      continue;
    }
    const text = part.text.replace(/\r/g, "").trim();
    const problem = classifyGuidanceText(text, ctx);
    if (problem) {
      rejected.push(problem);
      dropped.push({ text, reason: problem });
      continue;
    }
    if (segments.length >= GUIDANCE_MAX_SEGMENTS || total + text.length > GUIDANCE_TOTAL_MAX) {
      rejected.push("total_limit");
      dropped.push({ text, reason: "total_limit" });
      continue;
    }
    if (segments.some((existing) => fold(existing) === fold(text))) continue;
    segments.push(text);
    total += text.length;
  }
  return { segments, rejected, formalAddress: segments.filter(usesFormalAddress).length, dropped };
}

/** Kayitli `payload.guidance` okuma: eski kayitlarda yok; bicim bozuksa yok sayilir. Asla firlatmaz. */
export function parseStoredGuidance(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out = raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && item.length <= GUIDANCE_SEGMENT_MAX)
    .slice(0, GUIDANCE_MAX_SEGMENTS);
  return out.length > 0 ? out : null;
}

/**
 * Rehber bu turda gosterilebilir mi? Kaynak `fallback` olsa da (netlestirme motoru modelin turunu kendi
 * sorusuyla degistirir, karar 0283) model cevabi gecerliyse rehber kalir; gercek model/cikti hatasinda
 * (`fallbackReason` dolu), arastirma ya da iki model karsilastirmasi turunda ve `answer` turunda gosterilmez.
 */
export function guidanceApplies(input: {
  kind: string;
  fallbackReason: unknown;
  action: string;
  research: boolean;
  comparing: boolean;
  /** `answer` turunda ürün kanıtıyla doğrulanmış cevap var mı (varsa rehber gösterilmez). */
  answerUsable?: boolean;
}): boolean {
  return (
    input.kind === "turn" &&
    input.fallbackReason === null &&
    (input.action !== "answer" || input.answerUsable === false) &&
    !input.research &&
    !input.comparing
  );
}

function tokenSet(text: string): Set<string> {
  return new Set(
    fold(text)
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 4)
      .map((word) => word.slice(0, 6)),
  );
}

/**
 * Daha once kullaniciya verilen rehberi TEKRARLAYAN parcayi eler (konusma hafizasi, karar 0308 ek 2).
 * Yapisal: govde sozcuk koklerinin Jaccard benzerligi >= 0,5 ise tekrardir. Model metni degil, benzerlik olculur.
 */
export function dropRepeatedGuidance(
  segments: readonly string[],
  earlier: readonly string[],
): string[] {
  if (earlier.length === 0) return [...segments];
  const old = earlier.map(tokenSet);
  return segments.filter((segment) => {
    const mine = tokenSet(segment);
    if (mine.size === 0) return true;
    return !old.some((other) => {
      let shared = 0;
      for (const token of mine) if (other.has(token)) shared++;
      const union = mine.size + other.size - shared;
      return union > 0 && shared / union >= 0.5;
    });
  });
}

/**
 * Composer (sonuc sonrasi ikinci cagri) rehber istemi. Director'in hizli rehberini TAMAMLAR: sonuclara bakarak
 * daha derin, karar odakli genel bilgi. Ürüne ozgu degerlendirme `picks`/`claims` icindedir; `guidance` GENEL kalir.
 */
export const COMPOSER_GUIDANCE_INSTRUCTIONS = [
  "guidance (çıktının kök alanı, ürün kanıtlarından AYRI): kullanıcının bu sonuçlar karşısında karar vermesine yarayan GENEL bilgi. Kapsam: seçim ölçütlerini ve neden önemli olduklarını, teknolojiler/türler arasındaki farkı ve ödünleşimi (hangisi neyi kazandırır, neyi feda ettirir), kullanım senaryosuna göre hangi tercihin ne zaman değiştiğini, listedeki ürünlere bakarken dikkat edilecek noktaları. Bu bilgi ürün kanıtına dayanmaz; belirli bir ürünün özelliği gibi sunma, p-kimliği ya da ürün adı yazma (ürüne özgü her şey picks/claims içindedir). Derinliği sen belirle: sonuç az ya da yetersizse de genel rehberlik sürer; basit ihtiyaçta kısa, karmaşık karar durumunda ayrıntılı ol; sabit madde sayısı, kalıp ya da başlık yoktur. earlier_guidance kullanıcıya ZATEN verilen bilgidir: onu tekrar etme, gerekiyorsa üzerine koy; yeni bir şey katmıyorsan boş liste ver.",
  "Her parça {kind, text}; kind=general | about_shown | volatile | high_stakes (anlamları: genel bilgi / gösterilen ürüne bağlı / değişken (fiyat, stok, tarih, yeni model) / yanlışın zarar verdiği). Yalnız general gösterilir; etiketi dürüst ver.",
  "DOĞRULUK: yalnız emin olduğun bilgiyi yaz. Bir nominal değer (kapasite, güç, çözünürlük, hız) sonucu tek başına belirlemiyorsa, sonucu etkileyen diğer etkenleri ve değerin neye bağlı olduğunu söyle; kullanıcının durumunu bilmeden kesin sonuç, çarpan ya da eşik verme; tipik aralık verirsen koşulunu ve yaklaşık olduğunu belirt. Emin olmadığın rakamı yazma. Kullanıcıya yalnız 'sen' diye hitap et.",
].join("\n");
