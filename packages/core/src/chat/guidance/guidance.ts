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
 * `CHAT_GUIDANCE=on` VE kullanici `CHAT_GUIDANCE_USERS` listesinde (`*` DESTEKLENMEZ: genel acilis
 * ayri karardir). Liste yoksa kapali.
 */
export function isChatGuidanceEnabled(userId: number, env: Env = process.env): boolean {
  if (env.CHAT_GUIDANCE?.trim() !== "on") return false;
  const list = (env.CHAT_GUIDANCE_USERS ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return list.includes(String(userId));
}

export const GUIDANCE_INSTRUCTIONS = [
  "guidance (çıktının kök alanı): kullanıcının karar vermesine doğrudan yarayan GENEL alışveriş ve teknik bilgi parçaları. Boş liste geçerlidir. Kullanıcı yalnız bir ürün türü yazsa bile, o türü seçerken neye bakılacağını, kavramların gerçekte ne anlama geldiğini, teknolojiler/türler arasındaki farkları ve hangi kullanım durumunda hangi tercihin neden daha uygun olduğunu kullanıcı istemeden de açıkla. Gerektiğinde teknolojileri karşılaştır, bir ölçütün neden önemli ya da önemsiz olduğunu gerekçelendir. Bir ölçütü yalnız adıyla sayma: neden önemli olduğunu, hangi kullanım durumunda tercihin değiştiğini ve neyi feda ettiğini açıkla; bir parça tek bir fikri gerekçesiyle işlesin. Derinliği sen belirle: basit bir ihtiyaçta kısa, kararı gerçekten etkileyen bir konuda ayrıntılı ol; sabit madde sayısı ya da kalıp yoktur. 'Kaliteli seç', 'ihtiyacına uygun olanı al' gibi her ürüne uyan yüzeysel cümleler değer katmaz; yazma.",
  "Her parça {kind, text}: kind=general (kategori/teknoloji/seçim ölçütü; marka, teknoloji adı, model ailesi, rakam ve birimleri GENEL bilgi olarak kullanabilirsin), about_shown (katalogda gösterilen ya da gösterilecek belirli bir ürün/teklif hakkında; BUNU YAZMA, ürünleri sen görmedin), volatile (güncel fiyat, stok, kampanya, tarih, yeni çıkan model, mevzuat gibi değişken bilgi), high_stakes (sağlık, güvenlik, hukuk, çocuk/hayvan güvenliği gibi yanlışın zarar verdiği bilgi). Yalnız general parçalar gösterilir; kind etiketini dürüst ver, sunucu bağımsız denetler.",
  "DOĞRULUK: yalnız emin olduğun bilgiyi yaz. Tek bir nominal değer (kapasite, güç, çözünürlük, hız gibi) gerçek performansı ya da sonucu tek başına belirlemiyorsa bunu açıkça söyle ve sonucu etkileyen diğer etkenleri belirt. Kesin çarpan, oran ya da eşik ('en az X kat', 'Y yeter') verme; bunun yerine sonucu hangi etkenlerin değiştirdiğini ve değerin neye bağlı olduğunu anlat. Kullanıcının cihazını ya da durumunu bilmeden onun için kesin sonuç çıkarma. Emin olmadığın rakamı yazma; tipik aralık verirsen koşulunu ve yaklaşık olduğunu belirt.",
  "Katalogdaki ürün, fiyat, stok ya da mağaza hakkında hiçbir şey söyleme; kimlik (p1) ya da bağlantı yazma. Genel bilgiyi belirli bir ürünün doğrulanmış özelliği gibi sunma. Doğal, akıcı Türkçe. Kullanıcıya (message ve guidance dahil) tüm cevap boyunca yalnız 'sen' diye hitap et; 'siz', '-sınız', '-iniz' biçimlerini hiç kullanma. Daha önce verdiğin bilgiyi tekrarlama. Kullanıcı açıkça kısa cevap ya da yalnız ürün istediyse boş liste ver.",
  "Arama bu turda da yapılır; bu yüzden netleştirme sorusu zorunlu değildir. Yalnız cevabı sonuçları gerçekten değiştirecek ve genel bilgi karar için yetmiyorsa soru sor; yeterince anlaşıldıysa soru sorma.",
].join("\n");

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
  | "formal_address"
  | "total_limit";

/** Dogrulayicinin baglami: gosterilen urun basliklari (varsa) ve kullanici mesaji. */
export interface GuidanceContext {
  /** Bu turda/gorulen turda kullaniciya gosterilen ya da modele verilen urun basliklari. */
  shownTitles: readonly string[];
}

export interface GuidanceResult {
  segments: string[];
  rejected: GuidanceRejection[];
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
 * Parca gosterilen bir urunun basligindan ardisik >=2 sozcuk (ya da >=5 karakterli harf+rakam model kodu)
 * iceriyorsa o urune atif sayilir. Veriyle eslestirme: kelime listesi yok.
 */
function overlapsShownTitle(text: string, titles: readonly string[]): boolean {
  const body = words(text);
  if (body.length === 0 || titles.length === 0) return false;
  const joined = ` ${body.join(" ")} `;
  const bodySet = new Set(body);
  for (const title of titles) {
    const tw = words(title);
    for (const word of tw) {
      if (word.length >= 5 && /[a-z]/.test(word) && /\d/.test(word) && bodySet.has(word))
        return true;
    }
    for (let i = 0; i + 1 < tw.length; i++) {
      const a = tw[i] as string;
      const b = tw[i + 1] as string;
      // Iki ardisik sozcuk; cok kisa/genel (<=2 harf) sozcukler ortusme sayilmaz.
      if (a.length < 3 || b.length < 3) continue;
      if (joined.includes(` ${a} ${b} `)) return true;
    }
  }
  return false;
}

/**
 * Resmi hitap ("siz", "-siniz", "-iniz"): arayuzde kullaniciya "sen" denir; ayni cevapta karisim olmaz.
 * Yasak kelime listesi degil, bicim tutarliligi kontroludur.
 */
const FORMAL_ADDRESS_RE =
  /(?<![\p{L}])(?:siz|sizin|size|sizi|sizce|sizde|sizden)(?![\p{L}])|\p{L}{2,}(?:s[ıiuü]n[ıiuü]z|[ıiuü]n[ıiuü]z|lar[ıi]n[ıi]z|ler[ıi]n[ıi]z)(?![\p{L}])/iu;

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
  if (overlapsShownTitle(text, ctx.shownTitles)) return "shown_product_overlap";
  if (UI_BANNED_RE.test(text) || allCaps(text)) return "ui_rule";
  if (usesFormalAddress(text)) return "formal_address";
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
  let total = 0;
  for (const part of raw) {
    if (part.kind !== "general") {
      rejected.push("label_not_general");
      continue;
    }
    const text = part.text.replace(/\r/g, "").trim();
    const problem = classifyGuidanceText(text, ctx);
    if (problem) {
      rejected.push(problem);
      continue;
    }
    if (segments.length >= GUIDANCE_MAX_SEGMENTS || total + text.length > GUIDANCE_TOTAL_MAX) {
      rejected.push("total_limit");
      continue;
    }
    if (segments.some((existing) => fold(existing) === fold(text))) continue;
    segments.push(text);
    total += text.length;
  }
  return { segments, rejected };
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
}): boolean {
  return (
    input.kind === "turn" &&
    input.fallbackReason === null &&
    input.action !== "answer" &&
    !input.research &&
    !input.comparing
  );
}
