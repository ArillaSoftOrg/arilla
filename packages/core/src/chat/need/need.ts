/**
 * Karar 0344 — niyet (`need`) ve yetenek sözleşmesi. SAF: DB/ağ/model yok.
 *
 * Yorumlayıcı çağrısı (ek çağrı YOK) eylemden önce kullanıcının gerçekte ne istediğini `need` ile bildirir ve bunu
 * sunucunun verdiği yetenek listesine göre değerlendirir. Ürün listelemeyen niyetlerde arama başlamaz: tur `reply`
 * eylemiyle, önceki ürünlere ve arama niyetine dokunmadan cevaplanır.
 *
 * Yasak kelime listesi, sorgu şablonu ya da kategori kuralı YOKTUR: anlamı model değerlendirir. Sunucu yalnız iki
 * şeyi zorlar: (1) `need` ile eylem çelişirse arama yapılmaz, (2) hesapta kapalı olan yetenek açıkmış gibi kullanılmaz.
 */

type Env = Readonly<Record<string, string | undefined>>;

export const NEEDS = [
  "product_search",
  "web_product_search",
  "second_hand",
  "information",
  "web_research",
  "conversation",
  "unsupported",
] as const;
export type Need = (typeof NEEDS)[number];

/** Bayrak: `CHAT_NEED_ROUTING=on` + `CHAT_NEED_ROUTING_USERS` (`*` = herkes; liste yoksa kapalı). */
export function isNeedRoutingEnabled(userId: number, env: Env = process.env): boolean {
  return (
    env.CHAT_NEED_ROUTING?.trim() === "on" &&
    listed(env).some((id) => id === "*" || id === String(userId))
  );
}

/** Genel yayın (`*`): misafir ekranı da yeteneklerini açıkça söyler. */
export function isNeedRoutingPublic(env: Env = process.env): boolean {
  return env.CHAT_NEED_ROUTING?.trim() === "on" && listed(env).includes("*");
}

function listed(env: Env): string[] {
  return (env.CHAT_NEED_ROUTING_USERS ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// Yetenekler: o görüntüleyen için GERÇEKTEN açık olanlar
// ---------------------------------------------------------------------------

export const CAPABILITY_TEXT = {
  catalog_search:
    "Mağazalarda satılan ürünleri katalogda arama, fiyatlarını karşılaştırma, bütçe/marka/renk gibi tercihlere göre daraltma",
  general_guidance:
    "Ürünler, teknolojiler ve seçim ölçütleri hakkında genel bilgi verme (kendi bilginle, canlı veri olmadan)",
  web_product_search: "Kullanıcı isterse ürünü katalog dışında, internetteki mağazalarda arama",
  second_hand_listings: "İkinci el ürün ilanlarını ilan sitelerinde arama",
  web_research:
    "Ürün, marka ve teknolojiler hakkında internette kaynaklı araştırma (inceleme, test, kullanıcı deneyimi)",
  image_search: "Kullanıcının yüklediği fotoğraftaki ürüne benzer ürünleri arama",
  link_search: "Yapıştırılan ürün bağlantısından benzer ürünleri arama",
} as const;
export type Capability = keyof typeof CAPABILITY_TEXT;

// ---------------------------------------------------------------------------
// Model sözleşmesi
// ---------------------------------------------------------------------------

/** Talimat hesabın yeteneklerine göre kurulur: kapalı yetenek için "varmış gibi", açık yetenek için "yokmuş gibi" söz edilmez. */
export function needInstructions(capabilities: readonly Capability[]): string {
  const has = (capability: Capability) => capabilities.includes(capability);
  const secondHand = has("second_hand_listings");
  const web = has("web_product_search");
  const research = has("web_research");
  const search = [
    "product_search",
    "web_product_search",
    ...(secondHand ? ["second_hand"] : []),
  ].join(", ");
  const reply = [
    "information",
    "web_research",
    ...(secondHand ? [] : ["second_hand"]),
    "conversation",
    "unsupported",
  ].join(", ");
  return [
    "need (çıktının İLK alanı): eylemi seçmeden önce kullanıcının SON mesajıyla, konuşmanın bağlamı içinde gerçekte ne istediğine karar ver. Her mesaj ürün araması değildir. capabilities, bu kullanıcı için şu an yapabildiğin işlerin TAMAMIDIR; listede karşılığı olmayan bir işi yapabiliyormuş, yapıyormuş ya da birazdan yapacakmış gibi davranma; listede olanı da yapamıyormuş gibi anlatma.",
    [
      "need değerleri:",
      "- product_search: satılan bir ürünü görmek, bulmak, seçmek, daraltmak ya da değiştirmek istiyor. Yalnız ürün adı ya da türü yazması, hediye ya da ihtiyaç anlatması, gösterilen sonuçlara koşul eklemesi de budur. Hem bilgi hem ürün istiyorsa yine budur (bilgiyi guidance'a yaz). İstenen şey mağazadan alınabilen bir ürünse ve kararsızsan bunu seç.",
      "- web_product_search: bir ürünün katalog dışında, internette ya da başka mağazalarda aranmasını açıkça istiyor (inceleme ya da bilgi değil, ürünün kendisi).",
      "- second_hand: ürünün kullanılmış/ikinci el olanını istiyor.",
      "- information: bir şeyi öğrenmek, anlamak ya da kıyaslamak istiyor; bu mesajla ürün listesi istemiyor ve güvenle bildiğin genel bilgi ya da konuşmadaki bilgi yetiyor.",
      "- web_research: ürün, marka ya da teknoloji hakkında inceleme, test, kullanıcı deneyimi gibi güncel ya da kaynaklı BİLGİ istiyor.",
      "- conversation: selamlaşma, teşekkür, onay, duygu, vedalaşma ya da seninle ilgili soru; yapılacak bir iş yok.",
      "- unsupported: istediği sonuç capabilities ile elde edilemez: sonucu mağazadan alınabilen bir ürün değildir, canlı/güncel başka bir veri gerektirir ya da kullanıcı adına bir işlem yapmanı bekler.",
    ].join("\n"),
    `Eylem need ile tutarlı olmalı. ${search}: action="search" ve query dolu (gerçekten gerekiyorsa clarify). ${reply}: action="reply" (intent ve question null). result_facts verildiyse ve soru gösterilen ürünlerle ilgiliyse action="answer" kuralı aynen geçerlidir. Mesaj hiç anlaşılmıyorsa action="clarify". reply turunda arama YAPILMAZ; önceki ürünler ve arama koşulları ekranda ve hafızada kalır: onları yeniden sayma, yeniden önerme.`,
    "today bugünün tarihidir ve eğitim bilgin ondan eskidir: tanımadığın ya da sana göre henüz çıkmamış bir ürün bugün satılıyor olabilir. Kullanıcının adını verdiği bir ürünü bilmemen unsupported nedeni DEĞİLDİR; hiçbir alanda çıkmadığını, var olmadığını ya da satılmadığını yazma, adıyla ara.",
    [
      "reply iken message kullanıcıya verilen cevabın KENDİSİDİR: o mesaja özgü, doğal, sıcak ve kısa yaz; hazır kalıp kullanma, soruyu geri tekrarlama.",
      "- information: soruyu ilk cümlede doğrudan cevapla, derinliği guidance'a bırak.",
      research
        ? "- web_research: goal.kind evidence seç (modelleri kıyaslıyorsa compare) ve alanlarını doldur; message'ta neye bakacağını tek cümleyle söyle."
        : "- web_research: şu an internette araştırma yapamadığını söyle, güvenle bildiğin genel bilgiyi ver.",
      "- conversation: konuşmaya karşılık ver; seçenek listesi sunma, ürün tavsiyesi ekleme.",
      "- unsupported: neyi yapamadığını bir cümleyle açıkça ve özür dilemeye boğmadan söyle, mümkünse bunun için gerçekte nereye bakılabileceğini belirt, sonra yalnız capabilities içinden bu durumda işine gerçekten yarayacak bir yardım varsa onu öner; yoksa zorlama. Neler yapabildiğini anlatırken kendini konuşulan son ürüne ya da konuya daraltma; ölçü capabilities'tir. Yapamadığın iş için ayrıntı sorma, guidance boş olsun.",
      ...(secondHand
        ? []
        : [
            "- second_hand: ikinci el ilanlara bakamadığını söyle; istersen ürünün sıfırına ya da mağazaların yenilenmiş seçeneklerine bakabileceğini belirt.",
          ]),
      ...(web
        ? []
        : ["- web_product_search iken yalnız katalogda arayabildiğini message'ta belirt."]),
    ].join("\n"),
    "reply metninde de ürün, fiyat, stok, bağlantı uydurma; gösterilen ürünlerden yalnız shown_products içinde yazanı aktarabilirsin, orada olmayan bilgi için bilmediğini söyle.",
  ].join("\n");
}

/** `need` şemada İLK alandır: model önce niyete, sonra eyleme karar verir. `reply` eylemi de burada açılır. */
export function withNeed<T extends object>(schema: T): T {
  const copy = structuredClone(schema) as {
    required?: string[];
    properties?: Record<string, unknown>;
  };
  if (copy.properties) {
    const action = copy.properties.action as { enum?: string[] } | undefined;
    if (action?.enum) action.enum = [...action.enum, "reply"];
    copy.properties = { need: { type: "string", enum: [...NEEDS] }, ...copy.properties };
    copy.required = ["need", ...(copy.required ?? [])];
  }
  return copy as T;
}

export function parseNeed(raw: unknown): Need | null {
  const value = (raw as { need?: unknown } | null)?.need;
  return (NEEDS as readonly unknown[]).includes(value) ? (value as Need) : null;
}

/** Bu niyet, bu yeteneklerle ürün aramasına çıkabilir mi? */
export function needsProducts(need: Need, capabilities: readonly Capability[]): boolean {
  if (need === "product_search" || need === "web_product_search") return true;
  return need === "second_hand" && capabilities.includes("second_hand_listings");
}

// ---------------------------------------------------------------------------
// Metin denetimi
// ---------------------------------------------------------------------------

const PRICE_RE = /(?:₺\s?(\d[\d.,]*)|(\d[\d.,]*)\s?(?:₺|tl(?!\p{L})|try(?!\p{L})|lira))/giu;
const UNSAFE_RE = /https?:\/\/|www\.|<[a-z/]|(?<![\p{L}\d])p\d{1,2}(?![\p{L}\d])/iu;
const digits = (value: string) => value.replace(/[.,]\d{2}$/u, "").replace(/\D/gu, "");

/**
 * `reply` metninden dayanaksız cümleleri çıkarır: bağlantı, iç kimlik ve ne gösterilen ürünlerde ne de
 * kullanıcının mesajında geçen fiyat. Geçen cümleler aynen kalır; hiçbiri geçmezse `null`.
 */
export function groundedReply(
  message: string,
  evidence: { shown: readonly string[]; userTexts: readonly string[] },
): string | null {
  const known = new Set(
    [...evidence.shown, ...evidence.userTexts].flatMap((text) =>
      (text.match(/\d[\d.,]*/gu) ?? []).map(digits),
    ),
  );
  const sentences = message.match(/[^.!?]+(?:[.!?]+(?=[^\s.!?])[^.!?]+)*[.!?]*\s*/gu) ?? [message];
  const kept = sentences.filter(
    (sentence) =>
      !UNSAFE_RE.test(sentence) &&
      [...sentence.matchAll(PRICE_RE)].every((m) => known.has(digits(m[1] ?? m[2] ?? ""))),
  );
  const text = kept.join("").trim();
  return text === "" ? null : text;
}

/**
 * Modelin cevabı YOKKEN (hata, tavan, süzgeç, çelişki) söylenen dürüst metinler. Model çalışırken kullanılmaz:
 * cevabı model yazar.
 */
export const HONEST_TEXT = {
  filtered:
    "Mesajında kişisel ya da hassas bir bilgi olabileceği için onu yorumlamadım. O bilgi olmadan, ne aradığını ya da ne öğrenmek istediğini yazarsan yardımcı olurum.",
  unavailable:
    "Şu an mesajları yorumlayamıyorum, bu yüzden tahminle ürün listelemek istemedim. Biraz sonra yeniden yazabilirsin; aradığın ürünün adını yazarsan katalogda hemen bakabilirim.",
  unclear:
    "Ne istediğinden emin olamadım, tahminle ürün listelemek istemedim. Bir ürün mü arıyorsun, yoksa bir konuda bilgi mi istiyorsun?",
  cannot:
    "Bunu buradan yapamıyorum. Mağazalarda satılan ürünleri bulma, karşılaştırma ve seçme konusunda yardımcı olabilirim.",
} as const;
export type HonestReason = keyof typeof HONEST_TEXT;
