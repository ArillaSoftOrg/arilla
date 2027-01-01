/**
 * Katalog geneli benchmark sorgulari (arama kalite cercevesi): urun grubu basina tur / sizinti /
 * ikincil niyet deseni ve farkli sorgu turleri. TASLAK: desenler yapay zeka taslagidir, insan
 * onayi bekler (`label_source` = ai_draft). Desenler katlanmis metne uygulanir (judge.ts).
 *
 * Kimlik `grup-sinif-metin` bicimindedir: araya sorgu eklemek diger kimlikleri ve bolumlerini
 * degistirmez.
 */
import { foldForMatch } from "../../text-match.ts";
import type { BenchmarkCategory, BenchmarkClass, BenchmarkQuery } from "./judge.ts";

type Spec = Omit<BenchmarkQuery, "id" | "class" | "q" | "category">;
type Row = [BenchmarkClass, string, Spec?];

const r = String.raw;
const PARTS = r`yedek|replacement|\bspare\b|\bparts?\b|parca`;

export function queryId(group: string, cls: string, text: string): string {
  return `${group}-${cls}-${foldForMatch(text)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;
}

function group(
  id: string,
  category: BenchmarkCategory,
  base: Spec,
  rows: readonly Row[],
): BenchmarkQuery[] {
  return rows.map(([cls, text, spec]) => ({
    ...base,
    ...spec,
    id: queryId(id, cls, text),
    class: cls,
    category,
    q: text,
  }));
}

/** Aksesuar / parca sorgusu: ana urunun sizinti ve ikincil desenleri uygulanmaz. */
const acc = (type: string, rel?: string[]): Spec => ({
  type,
  ...(rel ? { rel } : {}),
  leak: undefined,
  secondary: undefined,
});
/** Kullanici ikincil turu ACIKCA istiyor: o tur birincildir. */
const asked = (type: string): Spec => ({ type, secondary: undefined });

export const CATALOG_QUERIES: readonly BenchmarkQuery[] = [
  // ---------------------------------------------------------------- elektronik
  ...group(
    "phone",
    "elektronik",
    {
      type: r`(cep telefonu|akilli telefon|smartphone|\bphone\b|iphone|galaxy [asmz]|redmi|poco)`,
      leak: r`(kilif|\bcase\b|\bcover\b|koruyucu|protector|tempered|\bfilm\b|kablo|cable|charger|sarj|holder|tutucu|\blens\b|\blcd\b|batarya|battery|${PARTS})`,
      secondary: r`(tuslu|feature phone|button phone|senior|yasli|walkie)`,
    },
    [
      ["short", "akıllı telefon"],
      ["short", "cep telefonu"],
      ["subtype", "tuşlu telefon", asked(r`(tuslu|feature phone|button phone|senior)`)],
      ["subtype", "yaşlılar için tuşlu telefon", asked(r`(tuslu|senior|yasli|button phone)`)],
      ["english", "smartphone"],
      ["inflection", "telefonlar"],
      ["price", "15000 tl altı telefon", { priceMaxTl: 15000 }],
      ["price", "10 bin ile 25 bin arası telefon", { priceMinTl: 10000, priceMaxTl: 25000 }],
      ["exclusion", "samsung olmayan telefon", { exclude: r`(samsung|galaxy)` }],
      ["brand_model", "samsung telefon", { rel: [r`(samsung|galaxy)`] }],
      ["brand_model", "iphone 15 serisi", { rel: [r`iphone 15`] }],
      ["use_case", "fotoğraf için telefon"],
      ["typo", "telfon"],
      ["mixed", "gaming telefon"],
      ["accessory", "telefon lensi", acc(r`(\blens\b|objektif)`)],
      ["spare_part", "iphone 11 batarya", acc(r`(batarya|battery|\bpil\b)`, [r`iphone ?11`])],
      ["compatibility", "iphone 13 uyumlu şarj aleti", acc(r`(sarj|charger|adapt)`)],
    ],
  ),
  ...group(
    "tv",
    "elektronik",
    {
      type: r`(televizyon|smart tv|qled|\boled\b|\btv\b)`,
      leak: r`(kumanda|remote|aski|mount|braket|bracket|\bstand\b|kablo|cable|anten|antenna|\bbox\b|\bstick\b|unitesi|sehpa|${PARTS})`,
      secondary: r`(tuplu|\bcrt\b|karavan|12 ?v\b)`,
    },
    [
      ["subtype", "akıllı televizyon"],
      ["brand_model", "vestel televizyon", { rel: [r`vestel`] }],
      ["attribute", "55 inç televizyon", { rel: [r`\b55`] }],
      ["price", "20000 tl altı televizyon", { priceMaxTl: 20000 }],
      ["accessory", "tv askı aparatı", acc(r`(aski|mount|bracket|braket)`)],
      ["accessory", "televizyon kumandası", acc(r`(kumanda|remote)`)],
      ["inflection", "televizyonlar"],
      ["english", "smart tv"],
    ],
  ),
  ...group(
    "computer",
    "elektronik",
    {
      type: r`(bilgisayar|laptop|dizustu|notebook|desktop|macbook|ideapad|vivobook|thinkpad|victus|\bomen\b|nitro|legion|\babra\b|excalibur)`,
      leak: r`(canta|\bbags?\b|sleeve|kilif|\bcase\b|stand|sogutucu|cooler|adaptor|adapter|charger|batarya|klavye(si)? |keyboard (for|cover)|mouse|sticker|skin|koruyucu|masasi|desk\b|hinge|mentese|anakart|motherboard|\bfan\b|vida|screw|${PARTS})`,
      secondary: r`(endustriyel|industrial|thin client|panel pc|fanless)`,
    },
    [
      ["subtype", "masaüstü bilgisayar", { rel: [r`(masaustu|desktop|mini pc|all in one)`] }],
      ["subtype", "endüstriyel bilgisayar", asked(r`(endustriyel|industrial|fanless|panel pc)`)],
      ["subtype", "mini pc", { rel: [r`mini`] }],
      ["clarification", "oyun bilgisayarı", { rel: [r`(gaming|oyun|oyuncu|\brtx|\bgtx|radeon)`] }],
      ["use_case", "üniversite için laptop"],
      ["use_case", "yazılım geliştirme için laptop"],
      ["inflection", "laptoplar"],
      ["inflection", "dizüstü bilgisayarlar"],
      ["mixed", "gaming bilgisayar", { rel: [r`(gaming|oyun|oyuncu|\brtx|\bgtx|radeon)`] }],
      ["constraint", "16 gb ram 512 gb ssd laptop", { rel: [r`16 ?gb`, r`512`] }],
      ["constraint", "40 bin altı rtx laptop", { rel: [r`rtx`], priceMaxTl: 40000 }],
      ["exclusion", "apple olmayan laptop", { exclude: r`(apple|macbook)` }],
      ["compatibility", "macbook air m2 kılıfı", acc(r`(kilif|\bcase\b|sleeve|canta)`)],
    ],
  ),
  ...group(
    "audio",
    "elektronik",
    {
      type: r`(kulaklik|headphone|earphone|earbud|headset|\btws\b)`,
      leak: r`(kilif|(protective|silicone|carrying) case|ear ?tips?|kulak ucu|sunger|ear ?pads?|\bstand\b|aski|holder|adaptor|adapter|sticker|${PARTS})`,
    },
    [
      ["subtype", "kulak üstü kulaklık", { rel: [r`(kulak ustu|kulakustu|over ?ear|on ?ear)`] }],
      ["subtype", "kulak içi kulaklık", { rel: [r`(kulak ici|in ?ear|earbud|\btws\b)`] }],
      ["brand_model", "jbl kulaklık", { rel: [r`jbl`] }],
      ["exclusion", "philips olmayan siyah kulaklık", { exclude: r`philips` }],
      ["constraint", "2000 tl altı siyah kulaklık", { rel: [r`(siyah|black)`], priceMaxTl: 2000 }],
      ["inflection", "kulaklıklar"],
      ["english", "noise cancelling headphones"],
      ["use_case", "koşu için kulaklık"],
    ],
  ),
  // ---------------------------------------------------------------- moda
  ...group(
    "dress",
    "moda",
    { type: r`(elbise|\bdress)`, secondary: r`(bebek|kostum|costume|cosplay|oyuncak bebek)` },
    [
      ["subtype", "abiye elbise", { rel: [r`(abiye|evening|party|gece)`] }],
      ["attribute", "siyah midi elbise", { rel: [r`(siyah|black)`, r`midi`] }],
      ["use_case", "düğün için elbise"],
      ["inflection", "elbiseler"],
      ["english", "summer dress"],
      ["price", "1000 tl altı elbise", { priceMaxTl: 1000 }],
      ["subtype", "cosplay kostümü", asked(r`(cosplay|kostum|costume)`)],
    ],
  ),
  ...group(
    "coat",
    "moda",
    {
      type: r`(\bmont\b|jacket|kaban|\bcoat\b|parka|\bceket)`,
      leak: r`(aski|hanger|\bfermuar\b|zipper|\bpatch\b)`,
      secondary: r`(kopek|kedi|\bpet\b|\bdog\b|oyuncak)`,
    },
    [
      ["short", "mont"],
      ["subtype", "şişme mont", { rel: [r`(sisme|puffer|down)`] }],
      ["subtype", "deri ceket", { rel: [r`(deri|leather)`] }],
      ["attribute", "erkek siyah kaban", { rel: [r`(erkek|\bmen)`] }],
      ["use_case", "kış için kalın mont"],
      ["english", "winter jacket"],
      ["exclusion", "deri olmayan ceket", { exclude: r`(\bderi\b|leather)` }],
    ],
  ),
  ...group(
    "topwear",
    "moda",
    { type: r`(tisort|t-?shirt|\btee\b|gomlek|shirt|kazak|sweat|hoodie|triko)` },
    [
      ["short", "kazak", { rel: [r`(kazak|sweater|triko|pullover)`] }],
      ["short", "gömlek", { rel: [r`(gomlek|shirt)`] }],
      ["attribute", "oversize siyah tişört", { rel: [r`(oversize|bol)`] }],
      ["brand_model", "nike sweatshirt", { rel: [r`nike`] }],
      ["inflection", "tişörtler"],
      ["mixed", "basic tişört"],
      ["price", "500 tl altı kazak", { priceMaxTl: 500 }],
    ],
  ),
  ...group(
    "trousers",
    "moda",
    { type: r`(pantolon|\bjeans?\b|\bpants\b|trousers|esofman alti|jogger)` },
    [
      ["short", "kot pantolon", { rel: [r`(kot|jean|denim)`] }],
      ["short", "eşofman altı", { rel: [r`(esofman|jogger|sweatpant)`] }],
      ["attribute", "yüksek bel kadın pantolon", { rel: [r`(kadin|women|ladies)`] }],
      ["typo", "pantalon"],
      ["english", "cargo pants", { rel: [r`cargo|kargo`] }],
    ],
  ),
  // ---------------------------------------------------------------- ayakkabi
  ...group(
    "shoes",
    "ayakkabi",
    {
      type: r`(ayakkabi|\bshoes?\b|sneaker|\bbot\b|\bboots?\b|sandalet|terlik|topuklu)`,
      leak: r`(bagcik|\blaces?\b|tabanlik|insole|boya|kalip|organizer|dolap|\brack\b|koruyucu|temizleyici|${PARTS})`,
      secondary: r`(bebek ilk adim|oyuncak|\bdoll\b|is guvenligi|safety shoe)`,
    },
    [
      ["subtype", "erkek bot", { rel: [r`(\bbot\b|boot)`, r`(erkek|\bmen)`] }],
      ["subtype", "topuklu ayakkabı", { rel: [r`(topuklu|heel|stiletto)`] }],
      ["subtype", "iş güvenliği ayakkabısı", asked(r`(is guvenligi|safety|celik burun)`)],
      ["subtype", "ev terliği", { rel: [r`(terlik|slipper)`] }],
      ["brand_model", "new balance 530", { rel: [r`530`] }],
      ["constraint", "42 numara siyah erkek spor ayakkabı", { rel: [r`(siyah|black)`] }],
      ["price", "2000 tl altı kadın spor ayakkabı", { priceMaxTl: 2000 }],
      ["inflection", "ayakkabılar"],
      ["english", "hiking boots", { rel: [r`(hiking|trekking|outdoor|yuruyus)`] }],
      ["accessory", "ayakkabı bağcığı", acc(r`(bagcik|\blaces?\b)`)],
      ["accessory", "ayakkabı tabanlığı", acc(r`(tabanlik|insole)`)],
    ],
  ),
  // ---------------------------------------------------------------- canta
  ...group(
    "bag",
    "canta",
    {
      type: r`(canta|\bbags?\b|handbag|backpack|valiz|bavul|suitcase)`,
      leak: r`(\baski\b|\bstrap\b|kayis|organizer|insert|duzenleyici|anahtarlik|keychain)`,
      secondary: r`(oyuncak|\bdoll\b|cop torbasi|saklama torbasi)`,
    },
    [
      [
        "constraint",
        "kadın omuz çantası",
        { rel: [r`(omuz|shoulder)`, r`(kadin|women|ladies|female|bayan)`] },
      ],
      ["short", "sırt çantası", { rel: [r`(sirt|backpack)`] }],
      ["short", "valiz", { type: r`(valiz|bavul|suitcase|luggage)` }],
      ["subtype", "el çantası", { rel: [r`(el canta|handbag|clutch|hand bag)`] }],
      [
        "subtype",
        "kabin boy valiz",
        { type: r`(valiz|bavul|suitcase|luggage)`, rel: [r`(kabin|cabin|20)`] },
      ],
      [
        "clarification",
        "seyahat için laptop sırt çantası",
        { rel: [r`(sirt|backpack)`, r`(laptop|notebook|bilgisayar)`] },
      ],
      ["use_case", "okul çantası", { rel: [r`(okul|school|sirt|backpack)`] }],
      ["attribute", "hakiki deri evrak çantası", { rel: [r`(deri|leather)`] }],
      ["inflection", "çantalar"],
      ["english", "crossbody bag", { rel: [r`(crossbody|capraz|messenger)`] }],
    ],
  ),
  // ---------------------------------------------------------------- parfum
  ...group(
    "perfume",
    "parfum",
    {
      type: r`(parfum|perfume|\bedp\b|\bedt\b|eau de)`,
      leak: r`(atomizer|\bbos\b|empty|refill bottle|sprey sise|\bkutu\b organizer|stand)`,
      secondary: r`(oda parfumu|araba kokusu|arac kokusu|air freshener|deodorant|body mist|tester)`,
    },
    [
      ["subtype", "erkek parfüm", { rel: [r`(erkek|\bmen\b|homme|pour lui)`] }],
      ["subtype", "kadın parfüm", { rel: [r`(kadin|women|femme|bayan)`] }],
      ["subtype", "oda parfümü", asked(r`(oda parfum|oda koku|room|diffuser)`)],
      [
        "subtype",
        "araba kokusu",
        asked(
          r`(arac|araba|\bcar\b|oto).*(koku|parfum|freshener)|(koku|parfum|freshener).*(arac|araba|\bcar\b|oto)`,
        ),
      ],
      ["use_case", "kış için parfüm"],
      ["use_case", "günlük kadın parfümü", { rel: [r`(kadin|women|femme|bayan)`] }],
      ["price", "1500 tl altı erkek parfüm", { priceMaxTl: 1500 }],
      ["inflection", "parfümler"],
      ["english", "eau de parfum women"],
    ],
  ),
  // ---------------------------------------------------------------- kozmetik
  ...group(
    "skincare",
    "kozmetik",
    {
      type: r`(krem|cream|serum|tonik|temizleme jeli|cleanser|nemlendirici|gunes|sunscreen|\bmaske\b|losyon)`,
      leak: r`(\bbos\b|empty|aplikator|spatula|organizer|dispenser|sise)`,
    },
    [
      ["short", "yüz kremi", { rel: [r`(yuz|face|facial)`] }],
      ["short", "güneş kremi", { rel: [r`(gunes|sun)`] }],
      ["short", "nemlendirici", { rel: [r`(nemlendir|moistur)`] }],
      ["attribute", "hyaluronik asit serum", { rel: [r`(hyalur|hyaluron)`] }],
      ["constraint", "yağlı cilt için yüz temizleme jeli", { rel: [r`(temizle|cleans|wash)`] }],
      ["english", "vitamin c serum", { rel: [r`(vitamin c|c vitamin)`] }],
      ["inflection", "kremler", { type: r`(krem|cream)` }],
    ],
  ),
  ...group(
    "makeup",
    "kozmetik",
    {
      type: r`(ruj|lipstick|fondoten|foundation|maskara|mascara|far paleti|eyeshadow|allik|blush|kapatici)`,
      leak: r`(\bbos\b|empty|organizer|kutu|firca|brush|sunger|sponge|stand)`,
    },
    [
      ["short", "ruj", { rel: [r`(\bruj|lip)`] }],
      ["short", "maskara", { rel: [r`(maskara|mascara|rimel)`] }],
      ["short", "fondöten", { rel: [r`(fondoten|foundation)`] }],
      ["accessory", "makyaj fırçası seti", acc(r`(firca|brush)`)],
      ["accessory", "makyaj organizeri", acc(r`(organizer|duzenleyici)`)],
      ["english", "matte lipstick", { rel: [r`(mat|matte)`] }],
    ],
  ),
  ...group(
    "haircare",
    "kozmetik",
    {
      type: r`(sampuan|shampoo|sac (bakim|maskesi|kremi|serumu)|hair (mask|oil|serum)|conditioner)`,
      leak: r`(firca|brush|dispenser|aparat|\bbos\b|empty)`,
      secondary: r`(kopek|kedi|\bpet\b|\bdog\b|\boto\b|arac)`,
    },
    [
      ["attribute", "kepek önleyici şampuan", { rel: [r`(kepek|dandruff)`] }],
      ["subtype", "saç maskesi", { rel: [r`(mask)`] }],
      ["subtype", "kedi şampuanı", asked(r`(kedi|\bcat\b|\bpet\b)`)],
      ["brand_model", "elseve şampuan", { rel: [r`elseve`] }],
    ],
  ),
  // ---------------------------------------------------------------- mobilya
  ...group(
    "sofa",
    "mobilya",
    {
      type: r`(koltuk takimi|ikili koltuk|uclu koltuk|kanepe|\bsofa\b|cekyat|berjer|armchair)`,
      leak: r`(kilif|\bcover\b|ortu|minder|cushion|\bayak|\blegs?\b|arac|araba|\bcar\b|\boto\b|${PARTS})`,
      secondary: r`(berber|oyuncu koltugu|ofis koltugu|oyuncak|dollhouse|minyatur|kedi|kopek|\bpet\b)`,
    },
    [
      ["short", "koltuk takımı"],
      ["short", "kanepe"],
      ["subtype", "ikili koltuk"],
      ["subtype", "çekyat", { rel: [r`(cekyat|sofa bed|yatakli)`] }],
      ["subtype", "berjer"],
      ["clarification", "küçük salon için koltuk"],
      ["subtype", "oyuncu koltuğu", asked(r`(oyuncu koltu|gaming chair|oyun koltu)`)],
      ["subtype", "ofis koltuğu", asked(r`(ofis|office|calisma).*(koltu|chair|sandalye)`)],
      ["accessory", "koltuk örtüsü", acc(r`(ortu|kilif|\bcover\b)`)],
      ["accessory", "oto koltuk kılıfı", acc(r`(kilif|\bcover\b)`, [r`(oto|arac|araba|\bcar\b)`])],
      ["inflection", "koltuklar"],
    ],
  ),
  ...group(
    "table",
    "mobilya",
    {
      type: r`(\bmasa(si)?\b|\btable\b|\bdesk\b|sehpa)`,
      leak: r`(ortu|cloth|\bcover\b|ayagi|\blegs?\b|lambasi|lamp|aksesuar|${PARTS})`,
      secondary: r`(oyuncak|dollhouse|minyatur|kamp)`,
    },
    [
      ["short", "çalışma masası", { rel: [r`(calisma|desk|ofis|office)`] }],
      ["short", "yemek masası", { rel: [r`(yemek|dining|mutfak)`] }],
      ["short", "orta sehpa", { rel: [r`(sehpa|coffee table)`] }],
      ["constraint", "120 cm beyaz çalışma masası", { rel: [r`120`, r`(beyaz|white)`] }],
      ["accessory", "masa örtüsü", acc(r`(ortu|tablecloth|table cloth)`)],
    ],
  ),
  ...group(
    "storage-furniture",
    "mobilya",
    {
      type: r`(dolap|gardirop|kitaplik|sifonyer|ayakkabilik|bookshelf|wardrobe|cabinet|komodin)`,
      leak: r`(mentese|hinge|kulp|handle|\bkilit\b|\block\b|sticker|folyo|magnet|${PARTS})`,
      secondary: r`(oyuncak|dollhouse|minyatur)`,
    },
    [
      ["short", "gardırop", { rel: [r`(gardirop|wardrobe|elbise dolabi)`] }],
      ["short", "kitaplık", { rel: [r`(kitaplik|bookshelf|bookcase)`] }],
      ["short", "komodin", { rel: [r`(komodin|nightstand|bedside)`] }],
      ["accessory", "dolap menteşesi", acc(r`(mentese|hinge)`)],
      ["accessory", "dolap kulpu", acc(r`(kulp|handle|knob)`)],
    ],
  ),
  // ---------------------------------------------------------------- ev yasam
  ...group(
    "bedding",
    "ev-yasam",
    {
      type: r`(nevresim|duvet|bedding|carsaf|bed sheet|yastik|pillow|yorgan|battaniye|blanket)`,
      secondary: r`(oyuncak|dollhouse|kedi|kopek|\bpet\b)`,
    },
    [
      ["short", "nevresim takımı", { rel: [r`(nevresim|duvet|bedding)`] }],
      ["short", "yastık", { rel: [r`(yastik|pillow)`] }],
      ["constraint", "çift kişilik pamuk nevresim", { rel: [r`(cift|double|queen|king)`] }],
      ["subtype", "yorgan", { rel: [r`(yorgan|duvet|comforter|quilt)`] }],
      ["typo", "nevrsim", { type: r`(nevresim|duvet|bedding)` }],
    ],
  ),
  ...group(
    "kitchenware",
    "ev-yasam",
    {
      type: r`(tencere|tava|\bpot\b|\bpan\b|bicak|knife|tabak|bardak|catal|kasik|saklama kabi|cookware)`,
      leak: r`(kapagi|\blid\b|sap\b|tutacak|altligi|bileyici|sharpener|\bstand\b)`,
      secondary: r`(oyuncak|\btoy\b|kamp|dollhouse|minyatur)`,
    },
    [
      ["short", "tencere seti", { rel: [r`(tencere|cookware|\bpot)`] }],
      ["short", "tava", { rel: [r`(tava|\bpan\b|skillet)`] }],
      ["short", "bıçak seti", { rel: [r`(bicak|knife|knives)`] }],
      ["short", "kahve fincanı", { type: r`(fincan|\bcup\b|\bmug\b|kupa)` }],
      ["accessory", "bıçak bileyici", acc(r`(bileyici|sharpener|bileme)`)],
      ["accessory", "tencere kapağı", acc(r`(kapa[kg]|\blid\b)`)],
    ],
  ),
  ...group(
    "decor",
    "ev-yasam",
    {
      type: r`(avize|aplik|abajur|lambader|\bhali\b|carpet|\brug\b|perde|curtain|ayna|mirror|duvar saati|wall clock|vazo|vase)`,
      leak: r`(ampul|\bbulb\b|kanca|hook|rustik|klips|clip|kaydirmaz|anti ?slip)`,
      secondary: r`(oyuncak|dollhouse|minyatur|\boto\b|arac ici)`,
    },
    [
      ["short", "avize", { rel: [r`(avize|chandelier|pendant)`] }],
      ["short", "perde", { rel: [r`(perde|curtain)`] }],
      ["short", "salon halısı", { rel: [r`(\bhali\b|carpet|\brug\b)`] }],
      ["short", "boy aynası", { rel: [r`(ayna|mirror)`] }],
      ["english", "wall clock", { rel: [r`(duvar saati|wall clock)`] }],
    ],
  ),
  // ---------------------------------------------------------------- beyaz esya
  ...group(
    "whitegoods",
    "beyaz-esya",
    {
      type: r`(buzdolabi|refrigerator|camasir makinesi|washing machine|bulasik makinesi|dishwasher|\bfirin\b|\boven\b|derin dondurucu|freezer|\bklima\b|ankastre)`,
      leak: r`(hortum|hose|filtre|filter|conta|gasket|raf\b|shelf|kapi kolu|ortu|\bcover\b|ayagi|altligi|temizleyici|deterjan|tablet|magnet|sticker|kurutmaligi|${PARTS})`,
      secondary: r`(oyuncak|\btoy\b|mini makyaj|portable usb|kamp)`,
    },
    [
      ["short", "buzdolabı", { rel: [r`(buzdolabi|refrigerator|fridge)`] }],
      ["short", "çamaşır makinesi", { rel: [r`(camasir|washing)`] }],
      ["short", "bulaşık makinesi", { rel: [r`(bulasik|dishwasher)`] }],
      ["short", "ankastre fırın", { rel: [r`(firin|oven)`] }],
      ["short", "klima", { rel: [r`(klima|air condition)`] }],
      ["brand_model", "arçelik buzdolabı", { rel: [r`arcelik`] }],
      ["attribute", "no frost buzdolabı", { rel: [r`no ?frost`] }],
      ["price", "30000 tl altı çamaşır makinesi", { priceMaxTl: 30000 }],
      ["spare_part", "buzdolabı rafı", acc(r`(raf|shelf)`, [r`(buzdolabi|fridge|refrigerator)`])],
      ["spare_part", "çamaşır makinesi hortumu", acc(r`(hortum|hose)`)],
      ["accessory", "bulaşık makinesi tableti", acc(r`(tablet|kapsul)`, [r`(bulasik|dishwasher)`])],
      ["inflection", "buzdolapları", { rel: [r`(buzdolabi|refrigerator)`] }],
    ],
  ),
  // ---------------------------------------------------------------- kucuk ev aletleri
  ...group(
    "vacuum",
    "kucuk-ev-aletleri",
    {
      type: r`(supurge|vacuum cleaner|robot vacuum|\bvakum)`,
      leak: r`(filtre|filter|torba|dust bag|firca|brush|hortum|hose|aparat|nozzle|batarya|battery|\bmop bezi|${PARTS})`,
      secondary: r`(cali supurge|faras|girgir|\bbroom\b|el supurgesi fircasi|vakum poset)`,
    },
    [
      ["subtype", "robot süpürge", { rel: [r`robot`] }],
      ["subtype", "dikey süpürge", { rel: [r`(dikey|sarjli|cordless|stick)`] }],
      ["subtype", "çalı süpürgesi", asked(r`(cali|\bbroom\b|faras|ot supurge)`)],
      ["price", "5000 tl altı süpürge", { priceMaxTl: 5000 }],
      ["brand_model", "roborock robot süpürge", { rel: [r`roborock`] }],
      ["spare_part", "robot süpürge yedek fırçası", acc(r`(firca|brush)`)],
      ["compatibility", "xiaomi robot süpürge uyumlu filtre", acc(r`(filtre|filter|hepa)`)],
      ["inflection", "süpürgeler"],
    ],
  ),
  ...group(
    "kitchen-appliance",
    "kucuk-ev-aletleri",
    {
      type: r`(blender|blendir|mikser|mixer|tost makine|toaster|kettle|su isitici|cay makine|kahve makine|coffee (maker|machine)|airfryer|air fryer|fritoz|mutfak robotu)`,
      leak: r`(bicak|blade|hazne|\bjar\b|kapak|\blid\b|conta|gasket|filtre|filter|kapsul|capsule|kagit|liner|kalip|\bmold\b|ortu|\bcover\b|${PARTS})`,
      secondary: r`(oyuncak|\btoy\b|kamp|12 ?v\b|arac ici)`,
    },
    [
      ["short", "kettle", { rel: [r`(kettle|su isitici)`] }],
      ["short", "çay makinesi", { rel: [r`(cay makine|tea maker|semaver)`] }],
      ["short", "mutfak robotu", { rel: [r`(mutfak robot|food processor|stand mixer)`] }],
      ["short", "el blenderi", { rel: [r`(blender|blendir)`] }],
      ["brand_model", "tefal tost makinesi", { rel: [r`tefal`] }],
      ["constraint", "3000 tl altı airfryer", { rel: [r`(air ?fryer|fritoz)`], priceMaxTl: 3000 }],
      ["accessory", "airfryer pişirme kağıdı", acc(r`(kagit|paper|liner)`)],
      ["accessory", "kahve makinesi filtresi", acc(r`(filtre|filter)`)],
    ],
  ),
  // ---------------------------------------------------------------- spor
  ...group(
    "fitness",
    "spor",
    {
      type: r`(dambil|dumbbell|halter|kosu bandi|treadmill|kondisyon bisikleti|pilates|yoga mat|\bmat\b|agirlik|kettlebell)`,
      leak: r`(kilif|canta|\bbag\b|organizer|yaglayici|lubricant|\bstand\b|${PARTS})`,
      secondary: r`(oyuncak|\btoy\b|anahtarlik)`,
    },
    [
      ["short", "dambıl seti", { rel: [r`(dambil|dumbbell)`] }],
      ["short", "koşu bandı", { rel: [r`(kosu bandi|treadmill|walking pad)`] }],
      ["short", "yoga matı", { rel: [r`(yoga|pilates|\bmat\b)`] }],
      ["use_case", "evde spor için ağırlık"],
      ["accessory", "koşu bandı yağı", acc(r`(yag|lubricant)`)],
      [
        "english",
        "resistance band",
        {
          type: r`(direnc|resistance).*(band|lastik|bant)|(band|lastik|bant).*(direnc|resistance)`,
        },
      ],
    ],
  ),
  ...group(
    "outdoor",
    "spor",
    {
      type: r`(cadir|\btent\b|uyku tulumu|sleeping bag|kamp sandalyesi|camping chair|termos|thermos)`,
      leak: r`(kazik|\bpegs?\b|direk|\bpoles?\b|\btarp\b|kapagi|\blid\b|strap|aski|tamir)`,
      secondary: r`(oyuncak|\btoy\b|play tent|oyun cadiri)`,
    },
    [
      ["constraint", "4 kişilik kamp çadırı", { rel: [r`(cadir|\btent\b)`, r`\b4`] }],
      ["short", "uyku tulumu", { rel: [r`(uyku tulumu|sleeping bag)`] }],
      ["short", "kamp sandalyesi", { rel: [r`(sandalye|chair)`] }],
      [
        "subtype",
        "çocuk oyun çadırı",
        asked(r`(cocuk|oyun|kids|play).*(cadir|tent)|(cadir|tent).*(cocuk|oyun|kids)`),
      ],
      ["accessory", "çadır kazığı", acc(r`(kazik|\bpegs?\b|stake)`)],
    ],
  ),
  // ---------------------------------------------------------------- otomotiv
  ...group(
    "auto",
    "otomotiv",
    {
      type: r`(paspas|floor mat|silecek|wiper|arac kamera|dash ?cam|aku takviye|jump starter|lastik|\btire|tyre|motosiklet kask|helmet|oto|arac|\bcar\b)`,
      secondary: r`(oyuncak|\btoy\b|diecast|model araba|uzaktan kumandali)`,
    },
    [
      ["short", "oto paspas", { type: r`(paspas|floor mat)` }],
      ["short", "silecek", { type: r`(silecek|wiper)` }],
      ["short", "araç içi kamera", { type: r`(arac.*kamera|dash ?cam|dvr|car camera)` }],
      ["short", "akü takviye cihazı", { type: r`(takviye|jump starter|booster)` }],
      ["short", "motosiklet kaskı", { type: r`(kask|helmet)` }],
      [
        "clarification",
        "araç içi telefon tutucu",
        { type: r`(tutucu|holder|\bmount\b)`, rel: [r`(arac|araba|\bcar\b|\boto\b|vehicle)`] },
      ],
      ["compatibility", "fiat egea paspas", { type: r`(paspas|floor mat)`, rel: [r`egea`] }],
      ["english", "car vacuum cleaner", { type: r`(supurge|vacuum)` }],
      ["subtype", "oyuncak araba", asked(r`(oyuncak|\btoy\b|diecast|model)`)],
    ],
  ),
  // ---------------------------------------------------------------- hirdavat
  ...group(
    "tools",
    "hirdavat",
    {
      type: r`(matkap|\bdrill\b|vidalama|testere|\bsaw\b|zimpara|sander|tornavida|screwdriver|pense|plier|anahtar takimi|wrench|metre|hirdavat)`,
      leak: r`(\buc(u|lari)?\b|\bbits?\b|mandren|chuck|batarya|battery|charger|sarj|canta|\bbag\b|organizer|\bzincir|${PARTS})`,
      secondary: r`(oyuncak|\btoy\b|tirnak|\bnail\b|manikur)`,
    },
    [
      ["short", "şarjlı matkap", { rel: [r`(matkap|drill)`] }],
      ["short", "tornavida seti", { rel: [r`(tornavida|screwdriver)`] }],
      ["short", "dekupaj testere", { rel: [r`(dekupaj|jig ?saw)`] }],
      ["short", "lazer metre", { rel: [r`(lazer|laser)`] }],
      ["subtype", "tırnak törpü makinesi", asked(r`(tirnak|\bnail\b|manikur)`)],
      ["accessory", "matkap ucu seti", acc(r`(\buc(u|lari)?\b|\bbits?\b)`)],
      ["brand_model", "bosch matkap", { rel: [r`bosch`] }],
      ["english", "cordless drill", { rel: [r`(matkap|drill)`] }],
    ],
  ),
  // ---------------------------------------------------------------- oyuncak
  ...group(
    "toys",
    "oyuncak",
    {
      type: r`(oyuncak|\btoys?\b|lego|yapi blok|building blocks?|puzzle|yapboz|\boyun seti|pelus|plush|\bbebek\b|\bdoll\b)`,
      leak: r`(saklama|organizer|\bbox\b for|display case|isik seti|light kit|${PARTS})`,
      secondary: r`(kedi|kopek|\bpet\b|yetiskin)`,
    },
    [
      ["short", "oyuncak"],
      ["short", "peluş oyuncak", { rel: [r`(pelus|plush)`] }],
      ["short", "yapboz", { rel: [r`(yapboz|puzzle)`] }],
      ["use_case", "3 yaş için oyuncak"],
      ["subtype", "kedi oyuncağı", asked(r`(kedi|\bcat\b)`)],
      ["brand_model", "lego technic", { rel: [r`technic`] }],
      ["constraint", "uzaktan kumandalı araba", { rel: [r`(kumandali|remote control|\brc\b)`] }],
      ["inflection", "oyuncaklar"],
    ],
  ),
  // ---------------------------------------------------------------- anne bebek
  ...group(
    "baby",
    "anne-bebek",
    {
      type: r`(bebek arabasi|puset|stroller|mama sandalyesi|oto koltugu|biberon|emzik|bebek bezi|diaper|besik|ana kucagi|\bbaby\b|bebek)`,
      leak: r`(kilif|\bcover\b|ortu|organizer|aski|hook|yedek|minder|\btekerlek|${PARTS})`,
      secondary: r`(oyuncak bebek|\bdoll\b|reborn|oyuncak)`,
    },
    [
      ["short", "bebek arabası", { rel: [r`(bebek arabasi|puset|stroller|pram)`] }],
      ["short", "mama sandalyesi", { rel: [r`(mama sandalye|high ?chair)`] }],
      ["short", "biberon", { rel: [r`(biberon|feeding bottle|baby bottle)`] }],
      ["short", "bebek bezi", { rel: [r`(bebek bezi|diaper)`] }],
      ["subtype", "bebek oto koltuğu", { rel: [r`(oto koltu|car seat)`] }],
      ["subtype", "oyuncak bebek", asked(r`(oyuncak|\bdoll\b|reborn)`)],
      ["accessory", "bebek arabası organizeri", acc(r`(organizer|canta|bag)`)],
      ["use_case", "yenidoğan için hediye"],
    ],
  ),
  // ---------------------------------------------------------------- evcil hayvan
  ...group(
    "pet",
    "evcil-hayvan",
    {
      type: r`(kedi|kopek|\bcat\b|\bdog\b|\bpet\b|akvaryum|aquarium|kus kafesi)`,
      secondary: r`(oyuncak pelus|t-?shirt|tisort|sticker|\bposter\b|kolye|figur)`,
    },
    [
      ["short", "kedi maması", { rel: [r`(mama|food)`] }],
      ["short", "kedi kumu", { rel: [r`(\bkum\b|litter)`] }],
      ["short", "kedi tırmalama tahtası", { rel: [r`(tirmalama|scratch)`] }],
      ["short", "köpek tasması", { rel: [r`(tasma|leash|collar|harness)`] }],
      ["short", "akvaryum filtresi", { rel: [r`(filtre|filter)`] }],
      ["constraint", "küçük ırk köpek yatağı", { rel: [r`(yatak|yatagi|\bbed\b)`] }],
      ["english", "cat toy", { rel: [r`(oyuncak|toy)`] }],
      ["typo", "kedi mamsı", { rel: [r`(mama|food)`] }],
    ],
  ),
  ...group(
    "auto-more",
    "otomotiv",
    {
      type: r`(paspas|silecek|wiper|koltuk kilifi|seat cover|direksiyon|steering|park sensor|polisaj|cila|buz kaziyici|bagaj|trunk|lastik|far\b|headlight|ampul|sarj|charger|arac|oto|\bcar\b)`,
    },
    [
      ["short", "direksiyon kılıfı", { rel: [r`(direksiyon|steering)`] }],
      ["short", "oto koltuk kılıfı", { rel: [r`(koltuk|seat)`, r`(kilif|cover)`] }],
      ["short", "park sensörü", { rel: [r`(park sens|parking sensor)`] }],
      ["short", "bagaj organizeri", { rel: [r`(bagaj|trunk)`] }],
      ["short", "araç şarj aleti", { rel: [r`(sarj|charger)`] }],
      ["spare_part", "far ampulü h7", { rel: [r`h7`] }],
      ["compatibility", "corolla uyumlu silecek", { rel: [r`(silecek|wiper)`] }],
      ["english", "car phone holder", { rel: [r`(holder|tutucu|mount)`] }],
      [
        "constraint",
        "siyah deri direksiyon kılıfı",
        { rel: [r`(deri|leather)`, r`(siyah|black)`] },
      ],
      ["inflection", "silecekler", { rel: [r`(silecek|wiper)`] }],
    ],
  ),
  ...group(
    "tools-more",
    "hirdavat",
    {
      type: r`(alet seti|tool set|merdiven|ladder|kaynak makinesi|welding|silikon tabanca|glue gun|bant|tape|vida|screw|dubel|kilit|lock|hortum|hose|avometre|multimeter|seviye|level|eldiven|glove)`,
    },
    [
      ["short", "alet çantası seti", { rel: [r`(alet|tool)`] }],
      ["short", "merdiven", { rel: [r`(merdiven|ladder)`] }],
      ["short", "sıcak silikon tabancası", { rel: [r`(silikon tabanca|glue gun)`] }],
      ["short", "dijital avometre", { rel: [r`(avometre|multimet)`] }],
      ["short", "asma kilit", { rel: [r`(kilit|padlock|\block\b)`] }],
      ["short", "iş eldiveni", { rel: [r`(eldiven|glove)`] }],
      ["short", "bahçe hortumu", { rel: [r`(hortum|hose)`] }],
      ["use_case", "duvara raf asmak için dübel", { rel: [r`(dubel|anchor|wall plug)`] }],
      ["english", "soldering iron", { rel: [r`(havya|solder)`] }],
      ["typo", "matkp", { rel: [r`(matkap|drill)`] }],
    ],
  ),
  ...group(
    "pet-more",
    "evcil-hayvan",
    { type: r`(kedi|kopek|\bcat\b|\bdog\b|\bpet\b|akvaryum|aquarium|kus|bird|hamster)` },
    [
      ["short", "kedi taşıma çantası", { rel: [r`(tasima|carrier|canta|bag)`] }],
      ["short", "köpek maması", { rel: [r`(mama|food)`] }],
      ["short", "kuş kafesi", { rel: [r`(kafes|cage)`] }],
      ["short", "hamster kafesi", { rel: [r`hamster`] }],
      ["short", "otomatik mama kabı", { rel: [r`(mama kabi|feeder)`] }],
      ["accessory", "akvaryum ısıtıcısı", { rel: [r`(isitici|heater)`] }],
      ["inflection", "köpek oyuncakları", { rel: [r`(oyuncak|toy)`] }],
      ["english", "dog harness", { rel: [r`(harness|gogus tasma)`] }],
    ],
  ),
  ...group(
    "sport-more",
    "spor",
    {
      type: r`(top\b|ball|raket|racket|forma|jersey|kayak|ski|yuzme|swim|boks|boxing|scooter|paten|skate|dizlik|knee|tayt|legging|matara|bottle)`,
    },
    [
      ["short", "futbol topu", { rel: [r`(futbol|soccer|football)`] }],
      ["short", "tenis raketi", { rel: [r`tenis|tennis`] }],
      ["short", "yüzücü gözlüğü", { rel: [r`(yuzucu|swim)`, r`(gozluk|goggle)`] }],
      ["short", "boks eldiveni", { rel: [r`(boks|boxing)`] }],
      ["short", "elektrikli scooter", { rel: [r`scooter`] }],
      ["short", "spor matarası", { rel: [r`(matara|bottle|shaker)`] }],
      ["subtype", "dizlik", { rel: [r`(dizlik|knee)`] }],
      ["constraint", "kadın yüksek bel spor taytı", { rel: [r`(tayt|legging)`, r`(kadin|women)`] }],
      ["exclusion", "nike olmayan spor çantası", { exclude: r`nike` }],
    ],
  ),
  ...group(
    "fashion-acc",
    "moda",
    {
      type: r`(gozluk|glasses|sunglasses|saat|watch|kemer|belt|sapka|\bhat\b|\bcap\b|bere|atki|scarf|kolye|necklace|yuzuk|\bring\b|kupe|earring|bileklik|bracelet|corap|sock|pijama|mayo|bikini|sutyen)`,
    },
    [
      ["short", "güneş gözlüğü", { rel: [r`(gunes gozlu|sunglass)`] }],
      ["short", "kadın kol saati", { rel: [r`(saat|watch)`, r`(kadin|women|ladies)`] }],
      ["short", "erkek deri kemer", { rel: [r`(kemer|belt)`, r`(deri|leather)`] }],
      ["short", "bere", { rel: [r`(\bbere\b|beanie)`] }],
      ["short", "gümüş kolye", { rel: [r`(kolye|necklace)`, r`(gumus|silver|925)`] }],
      ["short", "küpe", { rel: [r`(kupe|earring)`] }],
      ["short", "pijama takımı", { rel: [r`(pijama|pajama|sleepwear)`] }],
      ["short", "mayo", { rel: [r`(mayo|swimsuit|bikini)`] }],
      ["inflection", "çoraplar", { rel: [r`(corap|sock)`] }],
      ["english", "baseball cap", { rel: [r`(sapka|\bcap\b)`] }],
      ["exclusion", "altın olmayan küpe", { exclude: r`(\baltin\b|\bgold\b)` }],
      ["mixed", "vintage güneş gözlüğü", { rel: [r`(vintage|retro)`] }],
    ],
  ),
  ...group(
    "elec-more",
    "elektronik",
    {
      type: r`(powerbank|power bank|modem|router|yazici|printer|klavye|keyboard|mouse|monitor|webcam|mikrofon|microphone|projeksiyon|projector|akilli saat|smart ?watch|tablet|ssd|flash|usb bellek|hafiza karti|memory card|kamera|camera|hoparlor|speaker|oyun kolu|gamepad|kablo|cable|adaptor|adapter)`,
    },
    [
      ["short", "wifi router", { rel: [r`(router|modem|access point)`] }],
      ["short", "yazıcı", { rel: [r`(yazici|printer)`] }],
      ["short", "webcam", { rel: [r`webcam|web kamera`] }],
      ["short", "usb mikrofon", { rel: [r`(mikrofon|microphone)`] }],
      ["short", "projeksiyon cihazı", { rel: [r`(projeksiyon|projector)`] }],
      ["short", "hafıza kartı 128 gb", { rel: [r`128`, r`(kart|card|micro ?sd)`] }],
      [
        "subtype",
        "analog fotoğraf makinesi",
        { rel: [r`(analog|film)`, r`(kamera|camera|makine)`] },
      ],
      ["subtype", "retro oyun konsolu", { rel: [r`retro|nostalji`] }],
      ["exclusion", "logitech olmayan kablosuz mouse", { exclude: r`logitech` }],
      ["exclusion", "xiaomi olmayan akıllı saat", { exclude: r`(xiaomi|redmi|\bmi\b)` }],
      ["compatibility", "ipad 10 uyumlu kalem", { rel: [r`(kalem|pencil|stylus)`] }],
      ["compatibility", "nintendo switch uyumlu taşıma çantası", { rel: [r`switch`] }],
      ["compatibility", "ps5 için soğutma standı", { rel: [r`(ps5|playstation)`] }],
      ["mixed", "wireless şarj standı", { rel: [r`(sarj|charg)`] }],
      ["mixed", "outdoor hoparlör", { rel: [r`(hoparlor|speaker)`] }],
      [
        "constraint",
        "type c 65w hızlı şarj adaptörü",
        { rel: [r`65 ?w`, r`(sarj|charger|adapt)`] },
      ],
      ["price", "1000 tl altı powerbank 20000 mah", { rel: [r`(powerbank|power bank)`, r`20000`] }],
    ],
  ),
  ...group(
    "home-more",
    "ev-yasam",
    {
      type: r`(camasir sepeti|utu masasi|cop kovasi|trash|banyo|bath|havlu|towel|raf|shelf|askilik|hanger|saklama|storage|mum|candle|nemlendirici|humidifier|isitici|heater|vantilator|fan)`,
    },
    [
      ["short", "havlu seti", { rel: [r`(havlu|towel)`] }],
      ["short", "çöp kovası", { rel: [r`(cop kova|trash|waste bin)`] }],
      ["short", "hava nemlendirici", { rel: [r`(nemlendir|humidif)`] }],
      ["short", "vantilatör", { rel: [r`(vantilator|fan)`] }],
      ["short", "elektrikli ısıtıcı", { rel: [r`(isitici|heater)`] }],
      ["short", "duş rafı", { rel: [r`(raf|shelf|organizer)`] }],
      ["use_case", "küçük ev için katlanır çamaşır askısı", { rel: [r`(camasir|kurutma|drying)`] }],
      ["english", "scented candle", { rel: [r`(mum|candle)`] }],
    ],
  ),
  ...group(
    "cos-more",
    "kozmetik",
    {
      type: r`(tiras|shaver|epilator|sac duzlestirici|straightener|masa maskesi|oje|nail|dis fircasi|toothbrush|deodorant|vucut|body|makyaj)`,
    },
    [
      ["short", "tıraş makinesi", { rel: [r`(tiras|shaver|trimmer)`] }],
      ["short", "epilatör", { rel: [r`(epilat|ipl)`] }],
      ["short", "saç düzleştirici", { rel: [r`(duzlestir|straighten)`] }],
      ["short", "elektrikli diş fırçası", { rel: [r`(dis fircasi|toothbrush)`] }],
      ["short", "kalıcı oje seti", { rel: [r`(oje|gel polish|nail)`] }],
      ["spare_part", "diş fırçası yedek başlığı", { rel: [r`(baslik|head)`] }],
      ["spare_part", "tıraş makinesi yedek bıçağı", { rel: [r`(bicak|blade|head)`] }],
    ],
  ),
  // ---------------------------------------------------------------- uygun urun yok
  ...group("none", "kontrol", { absent: true }, [
    ["absent", "uçan halı motoru"],
    ["absent", "mor kadife antika saatçi tezgahı 1920ler"],
  ]),
  // ---------------------------------------------------------------- dogrulanmis eski hatalar
  ...group(
    "bug-phone",
    "elektronik",
    {
      type: r`(cep telefonu|akilli telefon|smartphone|iphone|galaxy [asmz]|redmi|poco)`,
      leak: r`(kilif|\bcase\b|\bcover\b|koruyucu|protector|\bfilm\b|kablo|charger|sarj aleti|tutucu|holder|${PARTS})`,
      secondary: r`(tuslu|feature phone|button phone)`,
      regression: true,
    },
    [
      ["short", "telefon"],
      ["accessory", "iphone 15 kılıfı", acc(r`(kilif|\bcase\b|\bcover\b)`, [r`iphone 15`])],
      [
        "accessory",
        "telefon tutucu araç içi",
        acc(r`(tutucu|holder|\bmount\b)`, [r`(arac|araba|\bcar\b|\boto\b|vehicle)`]),
      ],
    ],
  ),
  // Karar 0351: urun turu denetimi (hammadde, oyuncak bebek, kitap; ve hammadde/parca istendigindeki tersi).
  ...group(
    "bug-type-coat",
    "moda",
    {
      type: r`(\bmont\b|jacket|kaban|\bcoat|palto|parka|\bceket)`,
      leak: r`(fabric|kumas|\bcloth\b|\bdolls?\b)`,
      regression: true,
    },
    [
      ["attribute", "gri yün kaban"],
      ["attribute", "gri yün palto"],
    ],
  ),
  ...group(
    "bug-type-dress",
    "moda",
    { type: r`(elbise|dress)`, leak: r`(\bdolls?\b|plush|\btoys?\b)`, regression: true },
    [["attribute", "beyaz pamuk elbise"]],
  ),
  ...group(
    "bug-type-filter",
    "elektronik",
    {
      type: r`(filtre|filter)`,
      leak: r`(dikey supurge|sarjli supurge)`,
      regression: true,
    },
    [["spare_part", "robot süpürge filtresi"]],
  ),
  ...group(
    "bug-false-synonym",
    "ev-yasam",
    { type: r`(perde|curtain)`, leak: r`(blind box|maskara|\bruj\b)`, regression: true },
    [["short", "perde"]],
  ),
  ...group(
    "bug-false-synonym",
    "moda",
    { type: r`(esarp|scarf|shawl)`, leak: r`(saten|satin)`, regression: true },
    [["short", "ipek eşarp"]],
  ),
  ...group(
    "bug-false-synonym",
    "moda",
    { type: r`(sutyen|\bbra\b)`, leak: r`(bebek bezi|boxer)`, regression: true },
    [["short", "sütyen"]],
  ),
  ...group(
    "bug-type-bookcase",
    "mobilya",
    {
      type: r`(kitaplik|bookshel|bookcase|book rack)`,
      leak: r`(novel|manga|comics)`,
      regression: true,
    },
    [["attribute", "ahşap kitaplık"]],
  ),
  ...group(
    "bug-type-fabric",
    "mobilya",
    { type: r`(kumas|fabric)`, leak: r`(figure|cosplay|plush doll)`, regression: true },
    [
      ["short", "yün kumaş"],
      ["use_case", "kaban kumaşı"],
    ],
  ),
  ...group(
    "bug-type-cartridge",
    "elektronik",
    { type: r`(kartus|cartridge|toner)`, regression: true },
    [["spare_part", "yazıcı kartuşu"]],
  ),
  // Karar 0364: "knitted" (orme) kazak degildir.
  ...group(
    "bug-type-sweater",
    "moda",
    {
      type: r`(kazak|sweater|triko|pullover|jumper)`,
      leak: r`(\bhats?\b|beanie|bonnet|sapka|\bbere\b|ornament)`,
      regression: true,
    },
    [["attribute", "kırmızı kazak"]],
  ),
  // Karar 0353: bolum adi kelime olarak aranmaz ("Ev & Mobilya" kokundeki islak havlu, hasta bezi).
  ...group(
    "bug-department-furniture",
    "mobilya",
    {
      type: r`(mobilya|masa|sandalye|koltuk|dolap|sehpa|kitaplik|yatak|komodin|raf|kanepe|sofa|table|chair|cabinet|furniture|shelf)`,
      leak: r`(havlu|mendil|sabunluk|filtre|hurc)`,
      regression: true,
    },
    [["short", "mobilya"]],
  ),
  ...group(
    "bug-department-clothing",
    "moda",
    {
      type: r`(elbise|abiye|bluz|gomlek|pantolon|\bjean|etek|kazak|hirka|ceket|mont|kaban|sweat|esofman|tisort|t-shirt|\btayt|pijama|takim|dress|shirt|pants|jacket|coat|hoodie|shorts|skirt|sweater|blouse|jeans|trousers|sutyen|boxer)`,
      leak: r`(diaper|massager|\bdolls? clothes|shoes|sneakers)`,
      regression: true,
    },
    [
      ["short", "giyim"],
      ["short", "kadın giyim"],
      ["short", "erkek giyim"],
    ],
  ),
  // Karar 0362: benzerlik kapisi "termos" icin "termostat"/"thermostat" gecirir.
  ...group(
    "bug-lookalike-flask",
    "ev-yasam",
    {
      type: r`(termos(?!tat)|thermos(?!tat)|matara|tumbler|flask|vacuum bottle)`,
      leak: r`(termostat|thermostat|sensor|sensör)`,
      regression: true,
    },
    [["short", "termos"]],
  ),
  ...group("bug-laptop", "elektronik", { regression: true }, [
    [
      "accessory",
      "laptop soğutucu",
      {
        type: r`(sogutucu|cooler|cooling pad|cooling stand)`,
        leak: r`(\bcpu\b|heatsink|heat sink|termal|thermal|macun|for (lenovo|hp|dell|asus|acer|msi))`,
      },
    ],
    [
      "accessory",
      "notebook soğutucu",
      {
        type: r`(sogutucu|cooler|cooling pad|cooling stand)`,
        leak: r`(\bcpu\b|heatsink|heat sink|termal|thermal|macun|for (lenovo|hp|dell|asus|acer|msi))`,
      },
    ],
    ["spare_part", "laptop fanı", { type: r`(\bfan\b|sogutucu|cooler|cooling)` }],
    [
      "clarification",
      "seyahat tipi sırt laptop çantası",
      {
        type: r`(canta|\bbags?\b|backpack)`,
        leak: r`(vivobook|ideapad|thinkpad|\bssd\b|\bddr[45]\b)`,
      },
    ],
    [
      "clarification",
      "oyun için bilgisayar",
      {
        type: r`(bilgisayar|laptop|dizustu|notebook|desktop|\bomen\b|nitro|legion|victus|excalibur|\babra\b)`,
        rel: [r`(gaming|oyun|oyuncu|\brtx|\bgtx|radeon)`],
        leak: r`(mouse|\bfare\b|mouse ?pad|klavye(si)? |kulaklik|canta|\bbags?\b|sticker|stand|sogutucu|koltuk|masasi)`,
      },
    ],
    [
      "use_case",
      "üniversite için laptop",
      {
        type: r`(laptop|dizustu|notebook|macbook|ideapad|vivobook|thinkpad|bilgisayar)`,
        leak: r`(canta|\bbags?\b|backpack|sticker|skin|stand|sogutucu|mouse|kilif|sleeve|defter)`,
      },
    ],
  ]),
];
