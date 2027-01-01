/**
 * Arama benchmark sorgu seti (plan F-1), TASLAK: desenler yapay zeka taslagidir ve
 * insan onayi bekler (e3a emsali). Katalog cogunlukla AliExpress (Ingilizce baslik) +
 * Hepsiburada / Trendyol (Turkce); desenler iki dili de kapsar.
 *
 * Desenler katlanmis metne uygulanir (judge.ts): kucuk harf, Turkce karakter ASCII.
 * Sinif dagilimi ve holdout ayrimi `splitOf` ile; ayni kimlik hep ayni bolumde kalir.
 */
import type { BenchmarkCategory, BenchmarkQuery } from "./judge.ts";
import { CATALOG_QUERIES } from "./queries-catalog.ts";

// --- urun turu desenleri ----------------------------------------------------------
// HB/Trendyol bilgisayar basliklari cogunlukla "laptop" demez: ozellik imzasi (islemci + GB) ve marka
// hatti da kabul edilir; Turkce ek ("bilgisayari") kapanista serbest. Gercek urun ornekleri
// ("Monster Abra A5 ... Oyun Bilgisayari", "IdeaPad Slim 3 ... FreeDOS Notebook") benchmark.test.ts'te.
const PC_SPEC = String.raw`(?=.*\b(intel|core|i[3579]|ultra [579]|ryzen|apple m[1-4])\b)(?=.*\d+ ?gb\b)`;
const LAPTOP_LINE = String.raw`vivobook|zenbook|ideapad|thinkpad|thinkbook|legion|omen|victus|pavilion|abra|excalibur|tulpar|rog|tuf|nitro|aspire|inspiron|latitude|macbook`;
const DESKTOP = String.raw`masaustu|all in one|desktop|mini pc`;
const LAPTOP = String.raw`(\b(laptop|dizustu|notebook bilgisayar|tasinabilir bilgisayar|oyun bilgisayar|oyuncu bilgisayar|ultrabook|chromebook)|\b(${LAPTOP_LINE})\b|^(?!.*\b(${DESKTOP})\b)${PC_SPEC})`;
const PC = String.raw`(\b(laptop|dizustu|notebook|masaustu|all in one|mini pc|desktop (pc|computer)|oyuncu bilgisayar|oyun bilgisayar|gaming pc|bilgisayar)|\b(${LAPTOP_LINE})\b|^${PC_SPEC})`;
const AUDIO = String.raw`(kulaklik|headphone|earphone|earbud|headset|kulak ici|kulakustu|tws\b)`;
const WATCH_SMART = String.raw`(akilli saat|smart ?watch|smartwatch|akilli bileklik|fitness tracker)`;
const WATCH = String.raw`(\bsaat|\bwatch\b|smartwatch)`;
const CASE = String.raw`(kilif|\bcase\b|\bcover\b|kapak)`;
const POWERBANK = String.raw`(power ?bank|tasinabilir sarj|harici batarya)`;
const MOUSE = String.raw`(\bmouse\b|\bfare\b|\bmice\b)`;
const KEYBOARD = String.raw`(klavye|keyboard)`;
const MONITOR = String.raw`\bmonitor`;
const TABLET = String.raw`(\btablet\b|\bipad\b)`;
const DRONE = String.raw`(\bdrone\b|quadcopter)`;
const DRESS = String.raw`(elbise|\bdress)`;
const SHOE = String.raw`(ayakkabi|\bshoes?\b|sneaker|\bbot\b|\bboots?\b|terlik|sandalet)`;
const BAG = String.raw`(canta|\bbags?\b|handbag|backpack|\bsleeve\b)`;
const PERFUME = String.raw`(parfum|perfume|\bedp\b|\bedt\b|eau de)`;
const SHAMPOO = String.raw`(sampuan|shampoo)`;
const FLASK = String.raw`(termos|thermos|vacuum flask|insulated bottle)`;
const VACUUM = String.raw`(supurge|vacuum cleaner|robot vacuum|\bvakum)`;
const AIRFRYER = String.raw`(air ?fryer|fritoz|sicak hava fritoz)`;
const COFFEE = String.raw`(kahve makine|coffee maker|espresso (machine|makine)|coffee machine|filtre kahve makine|turk kahvesi makine)`;
const TV = String.raw`(televizyon|\btv\b|smart tv|qled|oled)`;
const BIKE = String.raw`(bisiklet|bicycle|\bbike\b)`;
const TENT = String.raw`(cadir|\btent\b)`;
const DRILL = String.raw`(matkap|\bdrill\b|vidalama)`;
const IRON = String.raw`(\butu\b|\biron\b|steam iron|buharli utu)`;
const BLENDER = String.raw`(blender|blendir)`;
const GLASSES = String.raw`(gozluk|glasses|sunglasses)`;
const RUG = String.raw`(\bhali\b|kilim|carpet|\brug\b)`;
const SPEAKER = String.raw`(hoparlor|speaker|soundbar)`;
const CABLE = String.raw`(\bkablo(su|lari)?\b|\bcables?\b)`;
const CHARGER = String.raw`(sarj aleti|sarj cihazi|charger|adaptor|adapter|sarj)`;
const LAMP = String.raw`(lamba|\blamp\b|fener|lantern|\blight\b|aydinlatma)`;
const CHAIR = String.raw`(sandalye|\bchair\b|koltuk)`;
const TABLE = String.raw`(\bmasa\b|\btable\b|\bdesk\b)`;
const SCALE = String.raw`(tarti|\bscale\b|terazi)`;
const JACKET = String.raw`(\bmont\b|jacket|kaban|\bcoat\b|parka|puffer)`;
// "mont" arayana yelek, takim / blazer ceketi ve bebek figuru giysisi sizintidir.
const LEAK_JACKET = String.raw`(\bvests?\b|yelek|\bsuits?\b|takim elbise|blazer|\b1/(6|12)\b)`;
const BLANKET = String.raw`(battaniye|blanket)`;
const TSHIRT = String.raw`(tisort|t-?shirt|\btee\b)`;
const DRYER = String.raw`(sac kurutma|hair ?dryer|fon makine)`;
const TOASTER = String.raw`(tost makine|toaster|sandwich maker|tostmatik)`;
const SSD = String.raw`\bssd\b`;
const PHONE = String.raw`(cep telefonu|akilli telefon|smartphone|\bphone\b|iphone|galaxy|redmi)`;
const CONSOLE = String.raw`(playstation|\bps5\b|oyun konsolu|\bconsole\b)`;
const HOLDER = String.raw`(tutucu|holder|\bmount\b)`;
const BEDDING = String.raw`(nevresim|duvet cover|bedding set)`;
const WALLET = String.raw`(cuzdan|wallet|kartlik)`;
const LEGO = String.raw`(\blego\b|yapi blok|building blocks?|\bbricks?\b)`;
const TRIPOD = String.raw`\btripod`;

// --- sizinti desenleri (ana urun aranirken aksesuar / parca) -----------------------
const PARTS = String.raw`yedek|replacement|\bspare\b|\bparts?\b|\bparca`;
// Gercek cihaz basliginda da gecen kelimeler ("ekran karti", "backlit keyboard", "uzun pil
// omru") sizinti sayilmaz: yalniz parca / aksesuar basligina ozgu bicimler.
const LEAK_LAPTOP = String.raw`(canta(?!li)|alt kasa|ust kasa|kasa kapak|bottom case|palm ?rest|\bbags?\b|sleeve|kilif|\bcase\b|\bstand\b|sogutucu|cooler|cooling pad|adaptor|adapter|charger|sarj aleti|batarya|\bbattery (for|replacement)|laptop battery|keyboard (for|replacement)|klavye(si)? (icin|uyumlu)|keycap|\blcd\b|screen (panel|display|replacement|for)|ekran (paneli|koruyucu)|hinge|mentese|anakart|motherboard|mainboard|(cpu |cooling )?fan for|vida|screw|sticker|\bskin\b|cikartma|koruyucu|protector|mouse ?pad|docking|\bhub\b|\bfor (lenovo|hp|dell|asus|acer|apple|macbook|msi|huawei|samsung|toshiba)\b|uyumlu|compatible|${PARTS})`;
const LEAK_PC = String.raw`(${LEAK_LAPTOP.slice(1, -1)}|\bboards?\b|\becu\b|connector|\bplug\b|soket|socket|kasa fani|power supply|\bpsu\b|\bdvd\b|optical drive|organizer|duzenleyici|bilgisayar masasi|computer desk)`;
// Kulakligin kendi basliginda "charging case", "sarj kutulu", "kablosuz" gecer: sizinti degil.
// Canta aranirken bilgisayarin kendisi (islemci + GB imzasi) ya da "Laptop + Canta" paketi sizintidir.
const LEAK_COMPUTER_BUNDLE = String.raw`(^${PC_SPEC}|(bilgisayar|laptop|notebook) ?\+ ?(canta|mouse))`;
const LEAK_AUDIO = String.raw`(kilif|(protective|silicone|silikon|hard|carrying) case|\bcase (for|cover)\b|\bcover\b|ear ?tips?|kulak ucu|sunger|ear ?pads?|cushion|\bstand\b|\baski\b|hanger|holder|\bkablo(su|lari)?\b|\bcables? for\b|charger for|sarj (aleti|kablosu)|sticker|adaptor|adapter|${PARTS})`;
const LEAK_WATCH = String.raw`(kordon|\bstrap|\bband\b|kayis|charger|sarj|koruyucu|protector|film|\bcase\b|kilif|bumper|${PARTS})`;
const LEAK_DEVICE = String.raw`(kilif|\bcase\b|\bcover\b|kalem|\bpen\b|stylus|ekran koruyucu|screen protector|tempered|film|stand|holder|tutucu|klavye|keyboard|bkablo(su|lari)?b|bcables?b|charger|sarj|${PARTS})`;
const LEAK_VACUUM = String.raw`(filtre|filter|torba|dust bag|firca|brush|hortum|hose|aparat|nozzle|batarya|battery|${PARTS})`;
const LEAK_MOUSE = String.raw`(mouse ?pad|mousepad|desk mat|\bfeet\b|skates|grip tape|${PARTS})`;
const LEAK_KEYBOARD = String.raw`(keycaps?|tus kapak|tus takimi|\bswitch(es)?\b|bilek destek|wrist rest|kilif|cover|sticker|koruyucu|protector|${PARTS})`;
const LEAK_MONITOR = String.raw`(stand|\barm\b|\bkol\b|mount|montaj|vesa|bkablo(su|lari)?b|bcables?b|light ?bar|isik cubugu|filtre|filter|${PARTS})`;
const LEAK_TV = String.raw`(kumanda|remote|aski|mount|braket|bracket|stand|bkablo(su|lari)?b|bcables?b|anten|antenna|\bbox\b|\bstick\b|${PARTS})`;
const LEAK_SHOE = String.raw`(bagcik|\blaces?\b|tabanlik|insole|boya|kalip|organizer|dolap|\brack\b|koruyucu|${PARTS})`;
const LEAK_COFFEE = String.raw`(kapsul|capsule|filtre|filter|\bpods?\b|holder|stand|temizleme|descal|${PARTS})`;
const LEAK_DRONE = String.raw`(pervane|propeller|batarya|battery|kumanda|controller|\bcase\b|canta|\bbag\b|${PARTS})`;
const LEAK_BIKE = String.raw`(\bzil\b|\bbell\b|lamba|light|kilit|\block\b|sele|saddle|lastik|\btires?\b|tyre|pedal|zincir|chain|tasiyici|\brack\b|kask|helmet|eldiven|glove|aksesuar|${PARTS})`;
const LEAK_CONSOLE = String.raw`(\bkol\b|controller|gamepad|kumanda|stand|charger|sarj|kilif|skin|sticker|\bcover\b|\bfan\b|${PARTS})`;
const LEAK_PHONE = String.raw`(kilif|\bcase\b|\bcover\b|ekran koruyucu|screen protector|tempered|film|bkablo(su|lari)?b|bcables?b|charger|sarj|holder|tutucu|\blens\b|${PARTS})`;
const LEAK_AIRFRYER = String.raw`(kagit|paper|liner|silikon|silicone|kalip|\bmold\b|sepet|basket|aksesuar|accessor|${PARTS})`;

const q = (
  id: string,
  cls: BenchmarkQuery["class"],
  text: string,
  spec: Omit<BenchmarkQuery, "id" | "class" | "q"> = {},
): BenchmarkQuery => ({ id, class: cls, q: text, ...spec });

const BASE_QUERIES: readonly BenchmarkQuery[] = [
  // --- kisa: tek ana urun turu ----------------------------------------------------
  q("short-laptop", "short", "laptop", { type: LAPTOP, leak: LEAK_LAPTOP }),
  q("short-bilgisayar", "short", "bilgisayar", { type: PC, leak: LEAK_PC }),
  q("short-kulaklik", "short", "kulaklık", { type: AUDIO, leak: LEAK_AUDIO }),
  q("short-akilli-saat", "short", "akıllı saat", { type: WATCH_SMART, leak: LEAK_WATCH }),
  q("short-powerbank", "short", "powerbank", {
    type: POWERBANK,
    leak: String.raw`(kilif|\bcase\b|bkablo(su|lari)?b|bcables?b)`,
  }),
  q("short-mouse", "short", "mouse", { type: MOUSE, leak: LEAK_MOUSE }),
  q("short-klavye", "short", "klavye", { type: KEYBOARD, leak: LEAK_KEYBOARD }),
  q("short-monitor", "short", "monitör", { type: MONITOR, leak: LEAK_MONITOR }),
  q("short-tablet", "short", "tablet", { type: TABLET, leak: LEAK_DEVICE }),
  q("short-drone", "short", "drone", { type: DRONE, leak: LEAK_DRONE }),
  q("short-elbise", "short", "elbise", { type: DRESS }),
  q("short-ayakkabi", "short", "ayakkabı", { type: SHOE, leak: LEAK_SHOE }),
  q("short-canta", "short", "çanta", {
    type: BAG,
    leak: String.raw`(\baski\b|\bstrap\b|kayis|organizer|insert|duzenleyici)`,
  }),
  q("short-parfum", "short", "parfüm", {
    type: PERFUME,
    leak: String.raw`(atomizer|\bbos\b|empty|refill bottle|sprey sise)`,
  }),
  q("short-sampuan", "short", "şampuan", {
    type: SHAMPOO,
    leak: String.raw`(firca|brush|dispenser|aparat)`,
  }),
  q("short-termos", "short", "termos", {
    type: FLASK,
    leak: String.raw`(kapak|\blid\b|strap|aski|\bsleeve\b)`,
  }),
  q("short-supurge", "short", "süpürge", { type: VACUUM, leak: LEAK_VACUUM }),
  q("short-airfryer", "short", "airfryer", { type: AIRFRYER, leak: LEAK_AIRFRYER }),
  q("short-kahve-makinesi", "short", "kahve makinesi", { type: COFFEE, leak: LEAK_COFFEE }),
  q("short-televizyon", "short", "televizyon", { type: TV, leak: LEAK_TV }),
  q("short-bisiklet", "short", "bisiklet", { type: BIKE, leak: LEAK_BIKE }),
  q("short-cadir", "short", "çadır", {
    type: TENT,
    leak: String.raw`(kazik|\bpegs?\b|direk|\bpoles?\b|tente|tarp)`,
  }),
  q("short-matkap", "short", "matkap", {
    type: DRILL,
    leak: String.raw`(\buc(u|lari)?\b|\bbits?\b|mandren|chuck|batarya|battery|charger|sarj)`,
    // Karar 0370: kategori agaci ikilendigi icin gercek matkaplar eleniyordu.
    regression: true,
  }),
  q("short-utu", "short", "ütü", {
    type: IRON,
    leak: String.raw`(masasi|\bboard\b|kilif|cover|taban|\bsole\b)`,
  }),
  q("short-blender", "short", "blender", {
    type: BLENDER,
    leak: String.raw`(bicak|blade|hazne|\bjar\b|kapak|\blid\b|conta|gasket|${PARTS})`,
  }),
  q("short-gozluk", "short", "gözlük", {
    type: GLASSES,
    // Karar 0413: kılıf/kutu/kese/zincir gözlük değildir; canlı sohbette "Glasses Case" sonuç listesini dolduruyordu.
    leak: String.raw`(kilif|\bcase\b|kordon|chain|strap|\bbez\b|cloth|vida|screw|nose pad|burunluk|\bkutu|\bbox\b|pouch|\bkese|zincir|lanyard)`,
    regression: true,
  }),
  q("short-hali", "short", "halı", {
    type: RUG,
    leak: String.raw`(kaydirmaz|anti ?slip|underlay|\bbant\b|tape)`,
  }),
  q("short-hoparlor", "short", "hoparlör", {
    type: SPEAKER,
    leak: String.raw`(kilif|\bcase\b|stand|aski|bkablo(su|lari)?b|bcables?b|${PARTS})`,
  }),
  q("short-lego", "short", "lego", { type: LEGO }),
  q("short-saat", "short", "kol saati", { type: WATCH, leak: LEAK_WATCH }),
  q("short-konsol", "short", "oyun konsolu", { type: CONSOLE, leak: LEAK_CONSOLE }),

  // --- uzun dogal dil -------------------------------------------------------------
  q("long-hafif-laptop", "long", "günlük kullanım için hafif laptop", {
    type: LAPTOP,
    leak: LEAK_LAPTOP,
  }),
  q("long-ofis-dizustu", "long", "ofis için uygun fiyatlı dizüstü bilgisayar", {
    type: LAPTOP,
    leak: LEAK_LAPTOP,
  }),
  q("long-oyun-bilgisayar", "long", "oyun oynamak için bilgisayar", {
    type: PC,
    rel: [String.raw`(gaming|oyun|oyuncu|\brtx|\bgtx|radeon)`],
    leak: LEAK_PC,
  }),
  q("long-spor-kulaklik", "long", "spor yaparken kullanabileceğim kablosuz kulaklık", {
    type: AUDIO,
    rel: [String.raw`(kablosuz|wireless|bluetooth|\btws\b)`],
    leak: LEAK_AUDIO,
  }),
  q("long-kalin-mont", "long", "kışın giyebileceğim kalın mont", { type: JACKET }),
  q("long-bebek-battaniye", "long", "bebek için yumuşak battaniye", {
    type: BLANKET,
    rel: [String.raw`(bebek|baby|infant|newborn)`],
  }),
  q("long-ev-kahve", "long", "evde kahve yapmak için makine", { type: COFFEE, leak: LEAK_COFFEE }),
  q("long-mutfak-tarti", "long", "mutfakta kullanmak için dijital tartı", {
    type: SCALE,
    rel: [String.raw`(mutfak|kitchen|food|gida)`],
  }),
  q("long-arac-tutucu", "long", "arabada telefonu tutacak bir şey", {
    type: HOLDER,
    rel: [String.raw`(arac|araba|\bcar\b|\boto\b|vehicle)`],
  }),
  q("long-sarj-saat", "long", "şarjı uzun giden akıllı saat", {
    type: WATCH_SMART,
    leak: LEAK_WATCH,
  }),
  q("long-kamp-lamba", "long", "kamp için taşınabilir lamba", {
    type: LAMP,
    rel: [String.raw`(kamp|camping|outdoor|tasinabilir|portable)`],
  }),
  q("long-gece-lambasi", "long", "çocuk odası için gece lambası", {
    type: String.raw`(gece lambasi|night ?light)`,
  }),
  q("long-kosu-ayakkabi", "long", "koşu için hafif spor ayakkabı", {
    type: SHOE,
    rel: [String.raw`(kosu|running|spor|sport|sneaker|trainer)`],
    leak: LEAK_SHOE,
  }),
  q("long-ofis-sandalye", "long", "bel destekli ofis sandalyesi", {
    type: CHAIR,
    rel: [String.raw`(ofis|office|calisma|ergonomi)`],
    leak: String.raw`(minder|cushion|tekerlek|wheels?\b|caster|kilif|\bcover\b|amortisor|piston|${PARTS})`,
  }),
  q("long-hizli-sarj", "long", "telefonum için hızlı şarj aleti", {
    type: CHARGER,
    rel: [String.raw`(hizli|fast|quick|\bpd\b|\d+ ?w\b)`],
  }),
  q("long-ince-elbise", "long", "yazın giyilecek ince elbise", { type: DRESS }),
  q("long-sessiz-fon", "long", "az ses yapan saç kurutma makinesi", {
    type: DRYER,
    leak: String.raw`(difuzor|diffuser|nozzle|aparat|stand|holder|aski)`,
  }),
  q("long-ogrenci-tablet", "long", "öğrenci için uygun fiyatlı tablet", {
    type: TABLET,
    leak: LEAK_DEVICE,
  }),
  q("long-hediye-parfum", "long", "hediye olarak alınabilecek parfüm", { type: PERFUME }),
  q("long-su-gecirmez-bot", "long", "yürüyüş için su geçirmez bot", {
    type: SHOE,
    rel: [String.raw`(su gecirmez|waterproof|water resistant|outdoor|trekking|hiking)`],
  }),
  q("long-katlanir-masa", "long", "balkon için katlanır masa", {
    type: TABLE,
    rel: [String.raw`(katlanir|folding|foldable)`],
    leak: String.raw`(ortu|cloth|\bcover\b|ayak\b|\blegs?\b)`,
  }),
  q("long-tost-makinesi", "long", "küçük mutfak için tost makinesi", { type: TOASTER }),
  q("long-tuy-supurge", "long", "evcil hayvan tüyü için süpürge", {
    type: VACUUM,
    leak: LEAK_VACUUM,
  }),
  q("long-oyuncu-laptop-butce", "long", "bütçe dostu oyuncu laptopu arıyorum", {
    type: LAPTOP,
    rel: [String.raw`(gaming|oyun|oyuncu|\brtx|\bgtx)`],
    leak: LEAK_LAPTOP,
  }),

  // --- belirsiz ------------------------------------------------------------------
  q("amb-pc", "ambiguous", "pc", { type: PC, leak: LEAK_PC }),
  q("amb-notebook", "ambiguous", "notebook", {
    type: String.raw`(laptop|dizustu|notebook|defter|ajanda|journal|planner)`,
    note: "laptop ve defter ikisi de kabul",
  }),
  q("amb-case", "ambiguous", "case", { type: String.raw`(kilif|\bcase\b|\bcover\b|kasa)` }),
  q("amb-kalem", "ambiguous", "kalem", { type: String.raw`(kalem|\bpens?\b|pencil|stylus)` }),
  q("amb-pil", "ambiguous", "pil", { type: String.raw`(\bpil\b|battery|batarya)` }),
  q("amb-saat", "ambiguous", "saat", { type: String.raw`(saat|watch|clock)` }),
  q("amb-ayna", "ambiguous", "ayna", { type: String.raw`(ayna|mirror)` }),
  q("amb-masa", "ambiguous", "masa", { type: TABLE }),
  q("amb-lamba", "ambiguous", "lamba", { type: LAMP }),
  q("amb-sarj", "ambiguous", "şarj", { type: String.raw`(sarj|charg|powerbank|power bank)` }),
  q("amb-kablo", "ambiguous", "kablo", { type: CABLE }),
  q("amb-desktop", "ambiguous", "desktop", {
    type: String.raw`(masaustu bilgisayar|desktop (pc|computer)|mini pc|bilgisayar)`,
    leak: LEAK_PC,
  }),
  q("amb-telefon", "ambiguous", "telefon", { type: PHONE, leak: LEAK_PHONE }),

  // --- cok dilli / karisik ---------------------------------------------------------
  q("ml-wireless-earbuds", "multilingual", "wireless earbuds", {
    type: AUDIO,
    rel: [String.raw`(wireless|kablosuz|bluetooth|\btws\b)`],
    leak: LEAK_AUDIO,
  }),
  q("ml-phone-case", "multilingual", "phone case", { type: CASE }),
  q("ml-smart-watch", "multilingual", "smart watch", { type: WATCH_SMART, leak: LEAK_WATCH }),
  q("ml-gaming-mouse", "multilingual", "gaming mouse", {
    type: MOUSE,
    rel: [String.raw`(gaming|oyun|oyuncu|\brgb\b|\bdpi\b)`],
    leak: LEAK_MOUSE,
  }),
  q("ml-mechanical-keyboard", "multilingual", "mechanical keyboard", {
    type: KEYBOARD,
    rel: [String.raw`(mechanical|mekanik)`],
    leak: LEAK_KEYBOARD,
  }),
  q("ml-power-bank", "multilingual", "power bank", { type: POWERBANK }),
  q("ml-air-fryer", "multilingual", "air fryer", { type: AIRFRYER, leak: LEAK_AIRFRYER }),
  q("ml-running-shoes", "multilingual", "running shoes", {
    type: SHOE,
    rel: [String.raw`(running|kosu|spor|sport|sneaker|trainer)`],
    leak: LEAK_SHOE,
  }),
  q("ml-coffee-machine", "multilingual", "coffee machine", { type: COFFEE, leak: LEAK_COFFEE }),
  q("ml-vacuum-cleaner", "multilingual", "vacuum cleaner", { type: VACUUM, leak: LEAK_VACUUM }),
  q("ml-baby-blanket", "multilingual", "baby blanket", {
    type: BLANKET,
    rel: [String.raw`(bebek|baby|infant|newborn)`],
  }),
  q("ml-bluetooth-speaker", "multilingual", "bluetooth speaker", {
    type: SPEAKER,
    rel: [String.raw`(bluetooth|kablosuz|wireless)`],
    leak: String.raw`(kilif|\bcase\b|stand|aski|bkablo(su|lari)?b|bcables?b|${PARTS})`,
  }),
  q("ml-usb-c-kablo", "multilingual", "usb c kablo", {
    type: CABLE,
    rel: [String.raw`(type ?-?c|usb ?-?c)`],
  }),
  q("ml-gaming-laptop", "multilingual", "gaming laptop", {
    type: LAPTOP,
    rel: [String.raw`(gaming|oyun|oyuncu|\brtx|\bgtx)`],
    leak: LEAK_LAPTOP,
  }),
  q("ml-kadin-sneaker", "multilingual", "kadın sneaker", {
    type: SHOE,
    rel: [String.raw`(kadin|women|woman|ladies|female)`],
    leak: LEAK_SHOE,
  }),
  q("ml-led-strip", "multilingual", "led strip", {
    type: String.raw`(led serit|led strip|strip light|serit led)`,
  }),
  q("ml-kablosuz-charger", "multilingual", "kablosuz charger", {
    type: CHARGER,
    rel: [String.raw`(kablosuz|wireless|magsafe|\bqi\b)`],
  }),

  // --- marka / model ---------------------------------------------------------------
  q("bm-iphone-15", "brand_model", "iphone 15", { type: String.raw`iphone 15`, leak: LEAK_PHONE }),
  q("bm-galaxy-s24", "brand_model", "samsung galaxy s24", {
    type: String.raw`(galaxy )?s24`,
    leak: LEAK_PHONE,
  }),
  q("bm-airpods-pro", "brand_model", "airpods pro", {
    type: String.raw`airpods pro`,
    leak: LEAK_AUDIO,
  }),
  q("bm-redmi-note-13", "brand_model", "xiaomi redmi note 13", {
    type: String.raw`redmi note 13`,
    leak: LEAK_PHONE,
  }),
  q("bm-ideapad", "brand_model", "lenovo ideapad", {
    type: LAPTOP,
    rel: [String.raw`ideapad`],
    leak: LEAK_LAPTOP,
  }),
  q("bm-hp-omen", "brand_model", "hp omen", {
    type: LAPTOP,
    rel: [String.raw`\bomen\b`],
    leak: LEAK_LAPTOP,
  }),
  q("bm-asus-rog", "brand_model", "asus rog laptop", {
    type: LAPTOP,
    rel: [String.raw`\brog\b`],
    leak: LEAK_LAPTOP,
  }),
  q("bm-macbook-air", "brand_model", "macbook air", {
    type: String.raw`macbook air`,
    leak: LEAK_LAPTOP,
  }),
  q("bm-dyson-v15", "brand_model", "dyson v15", {
    type: VACUUM,
    rel: [String.raw`dyson`, String.raw`\bv15\b`],
    leak: LEAK_VACUUM,
  }),
  q("bm-philips-airfryer", "brand_model", "philips airfryer", {
    type: AIRFRYER,
    rel: [String.raw`philips`],
    leak: LEAK_AIRFRYER,
  }),
  q("bm-air-max", "brand_model", "nike air max", {
    type: SHOE,
    rel: [String.raw`air max`],
    leak: LEAK_SHOE,
  }),
  q("bm-samba", "brand_model", "adidas samba", {
    type: SHOE,
    rel: [String.raw`samba`],
    leak: LEAK_SHOE,
  }),
  q("bm-jbl-flip", "brand_model", "jbl flip 6", {
    type: SPEAKER,
    rel: [String.raw`\bjbl\b`, String.raw`flip ?6`],
  }),
  q("bm-sony-xm5", "brand_model", "sony wh-1000xm5", {
    type: AUDIO,
    rel: [String.raw`1000 ?x ?m ?5`],
    leak: LEAK_AUDIO,
  }),
  q("bm-mx-master", "brand_model", "logitech mx master", {
    type: MOUSE,
    rel: [String.raw`mx master`],
    leak: LEAK_MOUSE,
  }),
  q("bm-stanley", "brand_model", "stanley termos", { type: FLASK, rel: [String.raw`stanley`] }),
  q("bm-excalibur", "brand_model", "casper excalibur", {
    type: LAPTOP,
    rel: [String.raw`excalibur`],
    leak: LEAK_LAPTOP,
  }),
  q("bm-monster-abra", "brand_model", "monster abra", {
    type: LAPTOP,
    rel: [String.raw`\babra\b`],
    leak: LEAK_LAPTOP,
  }),
  q("bm-kindle", "brand_model", "kindle", { type: String.raw`kindle`, leak: LEAK_DEVICE }),
  q("bm-ps5", "brand_model", "playstation 5", {
    type: String.raw`(playstation 5|\bps5\b)`,
    leak: LEAK_CONSOLE,
  }),

  // --- aksesuar isteyen (aksesuar ilgilidir, sizinti yok) ----------------------------
  // Karar 0265: "Dizustu Bilgisayar & Canta" paketi canta DEGILDIR (rol uyumu kapaliyken ilk 10'un yarisiydi).
  q("acc-laptop-canta", "accessory", "laptop çantası", {
    type: BAG,
    rel: [String.raw`(laptop|notebook|dizustu|macbook)`],
    leak: LEAK_COMPUTER_BUNDLE,
    regression: true,
  }),
  q("acc-laptop-bag", "accessory", "laptop bag", {
    type: BAG,
    rel: [String.raw`(laptop|notebook|dizustu|macbook)`],
    leak: LEAK_COMPUTER_BUNDLE,
    regression: true,
  }),
  q("acc-laptop-stand", "accessory", "laptop standı", {
    type: String.raw`(stand|yukseltici|holder|tutucu|riser)`,
    rel: [String.raw`(laptop|notebook|dizustu|macbook)`],
  }),
  q("acc-sarj-kablosu", "accessory", "telefon şarj kablosu", { type: CABLE }),
  q("acc-iphone-kilif", "accessory", "iphone 15 kılıf", {
    type: CASE,
    rel: [String.raw`iphone 15`],
  }),
  q("acc-airpods-kilif", "accessory", "airpods kılıfı", { type: CASE, rel: [String.raw`airpods`] }),
  q("acc-monitor-kolu", "accessory", "monitör kolu", {
    type: String.raw`(\bkol\b|\barm\b|stand|mount|aparat)`,
    rel: [MONITOR],
  }),
  q("acc-laptop-sogutucu", "accessory", "laptop soğutucu", {
    type: String.raw`(sogutucu|cooler|cooling|\bfan\b)`,
    rel: [String.raw`(laptop|notebook|dizustu)`],
  }),
  q("acc-mouse-pad", "accessory", "mouse pad", {
    type: String.raw`(mouse ?pad|mousepad|desk ?mat|masa pedi|fare altligi)`,
  }),
  q("acc-ekran-koruyucu", "accessory", "ekran koruyucu", {
    type: String.raw`(ekran koruyucu|screen protector|tempered|temperli|\bcam\b|hydrogel|\bfilm\b)`,
  }),
  q("acc-kulaklik-sunger", "accessory", "kulaklık yedek süngeri", {
    type: String.raw`(sunger|ear ?pads?|cushion|\bpads?\b)`,
  }),
  q("acc-supurge-filtre", "accessory", "süpürge filtresi", {
    type: String.raw`(filtre|filter|hepa)`,
    rel: [String.raw`(supurge|vacuum|robot)`],
  }),
  q("acc-saat-kordon", "accessory", "akıllı saat kordonu", {
    type: String.raw`(kordon|\bstrap|\bband\b|kayis)`,
  }),
  q("acc-laptop-adaptor", "accessory", "laptop şarj adaptörü", {
    type: String.raw`(adaptor|adapter|charger|sarj)`,
    rel: [String.raw`(laptop|notebook|dizustu)`],
  }),
  q("acc-laptop-batarya", "accessory", "laptop bataryası", {
    type: String.raw`(batarya|battery|\bpil\b)`,
    rel: [String.raw`(laptop|notebook)`],
  }),
  q("acc-keycap", "accessory", "keycap", { type: String.raw`(keycaps?|tus kapak|tus takimi)` }),
  q("acc-drone-pervane", "accessory", "drone pervanesi", { type: String.raw`(pervane|propeller)` }),
  q("acc-bisiklet-kask", "accessory", "bisiklet kaskı", { type: String.raw`(kask|helmet)` }),
  q("acc-tripod", "accessory", "kamera tripodu", { type: TRIPOD }),
  q("acc-arac-tutucu", "accessory", "araç telefon tutucu", {
    type: HOLDER,
    rel: [String.raw`(arac|araba|\bcar\b|\boto\b|vehicle)`],
  }),
  q("acc-ps-kol", "accessory", "playstation kolu", {
    type: String.raw`(\bkol\b|controller|gamepad|joystick)`,
    rel: [String.raw`(playstation|\bps[45]\b)`],
  }),

  // --- fiyat filtreli --------------------------------------------------------------
  // `priceMaxTl` / `priceMinTl`: acik fiyat kisiti (filtre dogrulugu, F0a). "ucuz", "uygun",
  // "en ucuz" kisit DEGIL: siralama tercihidir, filtre dogruluguna girmez.
  q("price-kulaklik-2000", "price", "2000 tl altı kulaklık", {
    type: AUDIO,
    leak: LEAK_AUDIO,
    priceMaxTl: 2000,
  }),
  q("price-tablet-10000", "price", "10000 tl altı tablet", {
    type: TABLET,
    leak: LEAK_DEVICE,
    priceMaxTl: 10000,
  }),
  q("price-laptop-30bin", "price", "30 bin tl altı laptop", {
    type: LAPTOP,
    leak: LEAK_LAPTOP,
    priceMaxTl: 30000,
  }),
  q("price-mouse-500", "price", "500 tl altı mouse", {
    type: MOUSE,
    leak: LEAK_MOUSE,
    priceMaxTl: 500,
  }),
  q("price-saat-aralik", "price", "1000 ile 3000 tl arası akıllı saat", {
    type: WATCH_SMART,
    leak: LEAK_WATCH,
    priceMinTl: 1000,
    priceMaxTl: 3000,
  }),
  q("price-kilif-ucuz", "price", "ucuz telefon kılıfı", { type: CASE }),
  q("price-supurge", "price", "uygun fiyatlı süpürge", { type: VACUUM, leak: LEAK_VACUUM }),
  q("price-powerbank", "price", "en ucuz powerbank", { type: POWERBANK }),
  q("price-oyuncu-laptop", "price", "50000 tl altı oyuncu laptop", {
    type: LAPTOP,
    rel: [String.raw`(gaming|oyun|oyuncu|\brtx|\bgtx)`],
    leak: LEAK_LAPTOP,
    priceMaxTl: 50000,
  }),
  q("price-tisort", "price", "300 tl altı tişört", { type: TSHIRT, priceMaxTl: 300 }),

  // --- oznitelik / renk ------------------------------------------------------------
  q("attr-siyah-kulaklik", "attribute", "siyah kablosuz kulaklık", {
    type: AUDIO,
    rel: [String.raw`(kablosuz|wireless|bluetooth|\btws\b)`],
    leak: LEAK_AUDIO,
  }),
  q("attr-beyaz-ayakkabi", "attribute", "beyaz spor ayakkabı", {
    type: SHOE,
    rel: [String.raw`(beyaz|white)`],
    leak: LEAK_SHOE,
  }),
  q("attr-kirmizi-elbise", "attribute", "kırmızı elbise", {
    type: DRESS,
    rel: [String.raw`(kirmizi|\bred\b|bordo|burgundy)`],
  }),
  q("attr-16gb-laptop", "attribute", "16 gb ram laptop", {
    type: LAPTOP,
    rel: [String.raw`16 ?gb`],
    leak: LEAK_LAPTOP,
  }),
  q("attr-1tb-ssd", "attribute", "1tb ssd", {
    type: SSD,
    rel: [String.raw`1 ?tb`],
    leak: String.raw`(kutu|enclosure|\bcase\b|kasa|kizak|caddy|adaptor|adapter|bkablo(su|lari)?b|bcables?b)`,
  }),
  q("attr-27-monitor", "attribute", "27 inç monitör", {
    type: MONITOR,
    rel: [String.raw`\b27`],
    leak: LEAK_MONITOR,
  }),
  q("attr-4k-tv", "attribute", "4k televizyon", {
    type: TV,
    rel: [String.raw`(\b4k\b|uhd|ultra hd)`],
    leak: LEAK_TV,
  }),
  q("attr-su-gecirmez-saat", "attribute", "su geçirmez akıllı saat", {
    type: WATCH_SMART,
    rel: [String.raw`(su gecirmez|waterproof|water resistant|\bip6[78]\b|\b5 ?atm\b)`],
    leak: LEAK_WATCH,
  }),
  q("attr-pamuk-nevresim", "attribute", "pamuklu nevresim takımı", {
    type: BEDDING,
    rel: [String.raw`(pamuk|cotton)`],
  }),
  q("attr-deri-cuzdan", "attribute", "deri cüzdan", {
    type: WALLET,
    rel: [String.raw`(deri|leather)`],
  }),
  q("attr-celik-termos", "attribute", "paslanmaz çelik termos", {
    type: FLASK,
    rel: [String.raw`(paslanmaz|stainless|celik|steel)`],
  }),
  q("attr-rgb-klavye", "attribute", "rgb oyuncu klavyesi", {
    type: KEYBOARD,
    rel: [String.raw`\brgb\b`],
    leak: LEAK_KEYBOARD,
  }),
  q("attr-type-c-kulaklik", "attribute", "type c kulaklık", {
    type: AUDIO,
    rel: [String.raw`(type ?-?c|usb ?-?c)`],
    leak: LEAK_AUDIO,
  }),
  q("attr-anc-kulaklik", "attribute", "aktif gürültü engelleyici kulaklık", {
    type: AUDIO,
    rel: [String.raw`(\banc\b|noise cancel|gurultu)`],
    leak: LEAK_AUDIO,
  }),
  q("attr-mekanik-klavye", "attribute", "mekanik klavye", {
    type: KEYBOARD,
    rel: [String.raw`(mekanik|mechanical)`],
    leak: LEAK_KEYBOARD,
  }),

  // --- kullanim amaci (yumusak terim, plan F-3'un hedefi) -----------------------------
  q("use-gunluk-laptop", "use_case", "günlük kullanım laptop", { type: LAPTOP, leak: LEAK_LAPTOP }),
  q("use-ofis-laptop", "use_case", "ofis kullanımı için laptop", {
    type: LAPTOP,
    leak: LEAK_LAPTOP,
  }),
  q("use-okul-laptop", "use_case", "okul için laptop", { type: LAPTOP, leak: LEAK_LAPTOP }),
  q("use-ogrenci-laptop", "use_case", "öğrenci laptopu", { type: LAPTOP, leak: LEAK_LAPTOP }),
  q("use-gunluk-canta", "use_case", "günlük kullanım için çanta", { type: BAG }),
  q("use-ofis-ayakkabi", "use_case", "ofis için ayakkabı", { type: SHOE, leak: LEAK_SHOE }),
  q("use-gunluk-spor", "use_case", "günlük spor ayakkabı", { type: SHOE, leak: LEAK_SHOE }),
  q("use-seyahat-sirt", "use_case", "seyahat için sırt çantası", {
    type: String.raw`(sirt cantasi|backpack|\bcanta)`,
  }),
  q("use-ev-supurge", "use_case", "ev için süpürge", { type: VACUUM, leak: LEAK_VACUUM }),
  q("use-araba-supurge", "use_case", "araba için süpürge", {
    type: VACUUM,
    rel: [String.raw`(arac|araba|\bcar\b|\boto\b|el supurge|handheld|portable|tasinabilir)`],
    leak: LEAK_VACUUM,
  }),
  q("use-hediyelik-parfum", "use_case", "hediyelik parfüm", { type: PERFUME }),
  q("use-yazlik-elbise", "use_case", "yazlık elbise", { type: DRESS }),
  q("use-kamp-cadir", "use_case", "kamp için çadır", { type: TENT }),
  q("use-oyun-kulaklik", "use_case", "oyun için kulaklık", {
    type: AUDIO,
    rel: [String.raw`(gaming|oyun|oyuncu)`],
    leak: LEAK_AUDIO,
  }),
  q("use-cocuk-tablet", "use_case", "çocuklar için tablet", { type: TABLET, leak: LEAK_DEVICE }),

  // Karar 0346: iki acik nitelik (renk + form); gevsetilmis kart dogru sayilmaz, bos sonuc yeglenir.
  q("use-direnc-bandi-sari-loop", "use_case", "sarı direnç bandı loop", {
    type: String.raw`(direnc (bandi|lastigi)|resistance (band|loop))`,
    rel: [String.raw`(sari|yellow)`, String.raw`(loop|halka)`],
    regression: true,
  }),

  // Karar 0370: kategorisi baska agacta duran gercek urun eleniyordu; "olmayan" dislama sayilmiyordu.
  q("bug-relevance-category-biberon", "brand_model", "philips avent biberon", {
    type: String.raw`(biberon|feeding bottle|baby bottle)`,
    rel: [String.raw`avent`],
    regression: true,
  }),
  q("bug-relevance-exclusion-siyah-olmayan-kulaklik", "exclusion", "siyah olmayan kulaklık", {
    type: AUDIO,
    exclude: String.raw`(\bsiyah\b|\bblack\b)`,
    regression: true,
  }),
  q("bug-relevance-exclusion-altin-olmayan-bileklik", "exclusion", "altın olmayan bileklik", {
    type: String.raw`(bileklik|bilezik|bracelet)`,
    exclude: String.raw`(\baltin\b|\bgold\b)`,
    regression: true,
  }),

  // "Parka" ve "puffer" mont sozlugunde yoktu: Ingilizce baslikli gercek montlar geride kaliyordu.
  q("use-erkek-mont", "use_case", "erkek mont", {
    type: JACKET,
    rel: [String.raw`(erkek|\bmen\b|\bmens\b|\bmale\b)`],
    leak: LEAK_JACKET,
    regression: true,
  }),
  q("use-siyah-erkek-mont", "use_case", "siyah erkek mont", {
    type: JACKET,
    rel: [String.raw`(siyah|black)`, String.raw`(erkek|\bmen\b|\bmens\b|\bmale\b)`],
    leak: LEAK_JACKET,
    regression: true,
  }),

  // --- yazim hatasi / ASCII klavye ---------------------------------------------------
  q("typo-laptp", "typo", "laptp", { type: LAPTOP, leak: LEAK_LAPTOP }),
  q("typo-bilgisyar", "typo", "bilgisyar", { type: PC, leak: LEAK_PC }),
  q("typo-kulaklik-ascii", "typo", "kulaklik", { type: AUDIO, leak: LEAK_AUDIO }),
  q("typo-akilli-saat-ascii", "typo", "akilli saat", { type: WATCH_SMART, leak: LEAK_WATCH }),
  q("typo-supurge-ascii", "typo", "supurge", { type: VACUUM, leak: LEAK_VACUUM }),
  q("typo-playstaion", "typo", "playstaion 5", {
    type: String.raw`(playstation 5|\bps5\b)`,
    leak: LEAK_CONSOLE,
  }),
  q("typo-samsun", "typo", "samsun galaxy", { type: String.raw`galaxy`, leak: LEAK_PHONE }),
  q("typo-tisort", "typo", "tisört", { type: TSHIRT }),
  q("typo-ayakabi", "typo", "ayakabı", { type: SHOE, leak: LEAK_SHOE }),
  q("typo-klavey", "typo", "klavey", { type: KEYBOARD, leak: LEAK_KEYBOARD }),

  // --- kontrol: katalogda karsiligi yok --------------------------------------------------
  q("absent-qzx", "absent", "qzxwvkj", { absent: true }),
  q("absent-xyzzy", "absent", "xyzzyplugh", { absent: true }),
  q("absent-zzq", "absent", "zzqqxxww tlmn", { absent: true }),
];

// Ilk setin kategorisi urun turu deseninden (ya da sorgu metninden) turetilir.
const CATEGORY_PATTERNS: readonly [BenchmarkCategory, RegExp][] = [
  ["kontrol", /^absent-/],
  ["ayakkabi", /ayakk?abi|sneaker|shoes|bot\b|samba|air-max|ayakabi/],
  ["parfum", /parfum/],
  ["kozmetik", /sampuan/],
  ["canta", /canta|cuzdan|sirt/],
  ["moda", /elbise|mont|tisort|gozluk|kol-saati|use-yazlik|short-saat/],
  ["mobilya", /sandalye|masa\b|katlanir-masa/],
  ["beyaz-esya", /buzdolab|camasir/],
  ["kucuk-ev-aletleri", /supurge|airfryer|fryer|kahve|utu|blender|tost|fon|coffee|vacuum|dyson/],
  ["spor", /bisiklet|cadir|termos|stanley|kamp|bike|direnc/],
  ["hirdavat", /matkap/],
  ["oyuncak", /lego|drone/],
  ["anne-bebek", /bebek|baby|cocuk|gece-lambasi/],
  ["otomotiv", /arac|araba/],
  ["ev-yasam", /hali|battaniye|nevresim|tarti|lamba|ayna|mutfak/],
];

function categoryOf(query: BenchmarkQuery): BenchmarkCategory {
  return CATEGORY_PATTERNS.find(([, pattern]) => pattern.test(query.id))?.[0] ?? "elektronik";
}

export const BENCHMARK_QUERIES: readonly BenchmarkQuery[] = [
  ...BASE_QUERIES.map((query) => ({ ...query, category: categoryOf(query) })),
  ...CATALOG_QUERIES,
];

export const BENCHMARK_DATASET_NAME = "search-benchmark-v2-draft";
