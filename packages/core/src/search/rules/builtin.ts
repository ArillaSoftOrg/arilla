/**
 * Yerlesik kural seti (karar 0225, surum 0). DB'de etkin surum yoksa ya da okunamazsa bu kullanilir;
 * yonetim panelinin "yerlesik seti taslaga al" eylemi de bunu kopyalar.
 *
 * Global siniflarin `strong` yuzeyleri 0197'nin `STRONG_ACCESSORY_TITLE` listesiyle birebir ayni kapsamdadir
 * (+ Almanca karsiliklar); boylece tur bilinmeyen sorguda davranis 0197 ile aynidir. Tur bagli siniflar
 * (filtre, toz torbasi, numune...) yalniz o turun sorgusunda uygulanir: global yasakli kelime degildir.
 * Tum yuzeyler KATLANMIS bicimdedir (`foldForMatch`: ı->i, ş->s, ü->u ...).
 */
import type {
  NegativeRule,
  RuleClass,
  RuleLang,
  RuleSnapshot,
  RuleSurface,
  RuleType,
} from "./types.ts";

type S = [text: string, lang: RuleLang, match?: RuleSurface["match"]];
const strong = (...items: S[]): RuleSurface[] =>
  items.map(([text, lang, match]) => ({ text, lang, match: match ?? "word", strength: "strong" }));
const weak = (...items: S[]): RuleSurface[] =>
  items.map(([text, lang, match]) => ({ text, lang, match: match ?? "word", strength: "weak" }));
const t = (...items: S[]): RuleType["surfaces"] =>
  items.map(([text, lang, match]) => ({ text, lang, match: match ?? "word" }));

/** 0197: "(phone|silicone|...) (case|cover)s?" kalibinin acik yuzeyleri. */
const CASE_PHRASES: RuleSurface[] = [
  "phone",
  "silicone",
  "silikon",
  "clear",
  "transparent",
  "shockproof",
  "magnetic",
  "protective",
  "flip",
].flatMap((adj) =>
  ["case", "cases", "cover", "covers"].map(
    (noun): RuleSurface => ({
      text: `${adj} ${noun}`,
      lang: "en",
      match: "word",
      strength: "strong",
    }),
  ),
);

const TYPES: RuleType[] = [
  {
    id: "phone",
    surfaces: t(
      ["telefon", "tr", "stem"],
      ["smartphone", "en", "stem"],
      ["phone", "en"],
      ["phones", "en"],
      ["iphone", "en", "stem"],
      ["handy", "de", "stem"],
      ["mobiltelefon", "de", "stem"],
    ),
  },
  {
    id: "tablet",
    surfaces: t(["tablet", "tr", "stem"], ["ipad", "en", "stem"]),
  },
  {
    id: "headphone",
    surfaces: t(
      ["kulaklik", "tr", "stem"],
      ["headphone", "en", "stem"],
      ["headset", "en", "stem"],
      ["earphone", "en", "stem"],
      ["earbud", "en", "stem"],
      ["kopfhorer", "de", "stem"],
    ),
  },
  {
    id: "watch",
    surfaces: t(
      ["akilli saat", "tr", "stem"],
      ["saat", "tr", "stem"],
      ["smartwatch", "en", "stem"],
      ["smart watch", "en", "stem"],
      ["watch", "en"],
      ["uhr", "de"],
    ),
  },
  {
    id: "laptop",
    surfaces: t(
      ["laptop", "en", "stem"],
      ["dizustu", "tr", "stem"],
      ["bilgisayar", "tr", "stem"],
      ["notebook", "en", "stem"],
      ["computer", "en", "stem"],
    ),
  },
  {
    id: "vacuum",
    surfaces: t(
      ["supurge", "tr", "stem"],
      ["vacuum", "en", "stem"],
      ["staubsauger", "de", "stem"],
      ["saugroboter", "de", "stem"],
    ),
  },
  {
    id: "powerbank",
    surfaces: t(["powerbank", "en", "stem"], ["power bank", "en", "stem"]),
  },
  {
    // Karar 0314: mouse (fare) bir cihaz turudur; sozluk "fare"yi baglar, burada yalniz "mouse" yazimlari.
    id: "mouse",
    surfaces: t(["mouse", "en"], ["mice", "en"]),
  },
  {
    // Karar 0313: klavye bir cihaz turudur. Baslikta "keyboard" gecen mouse pad, hava ufleyici, bilek
    // destegi, tus kapagi ve laptop yedek klavyesi klavye degildir.
    id: "keyboard",
    surfaces: t(["klavye", "tr", "stem"], ["keyboard", "en", "stem"]),
  },
  {
    // Gözlük bir ürün türüdür (güneş/numara gözlüğü, "gözlüğü" hâli dâhil). Sorguda "gözlük kılıfı" gibi bir sınıf
    // ifadesi varsa tür sayılmaz (aynı ilke: klavye kılıfı). Yalnız "glasses" yazılmaz: bardak da "glasses"tır.
    id: "eyewear",
    surfaces: t(
      ["gozluk", "tr", "stem"],
      ["gozlug", "tr", "stem"],
      ["sunglasses", "en", "stem"],
      ["eyeglasses", "en", "stem"],
      ["eyewear", "en", "stem"],
    ),
  },
  {
    id: "perfume",
    surfaces: t(
      ["parfum", "tr", "stem"],
      ["perfume", "en", "stem"],
      ["fragrance", "en", "stem"],
      ["cologne", "en", "stem"],
    ),
  },
  {
    id: "sofa",
    surfaces: t(
      ["koltuk", "tr", "stem"],
      ["kanepe", "tr", "stem"],
      ["sofa", "en", "stem"],
      ["couch", "en", "stem"],
    ),
  },
  {
    id: "camera",
    surfaces: t(
      ["kamera", "tr", "stem"],
      ["camera", "en", "stem"],
      ["fotograf makine", "tr", "stem"],
      ["fotograf makina", "tr", "stem"],
    ),
  },
  {
    id: "drone",
    surfaces: t(["drone", "en", "stem"], ["quadcopter", "en", "stem"]),
  },
  // Genel alet/makine turu: parcalari (tekerlek, vida, conta...) ana urun aramasinda asagi iner.
  // Listenin SONUNDA durur: "fotograf makinesi" kamera turunde kalir.
  {
    id: "machine",
    surfaces: t(
      ["makine", "tr", "stem"],
      ["makina", "tr", "stem"],
      ["matkap", "tr", "stem"],
      ["testere", "tr", "stem"],
      ["kompresor", "tr", "stem"],
      ["jenerator", "tr", "stem"],
      ["zimpara", "tr", "stem"],
      ["machine", "en", "stem"],
      ["maschine", "de", "suffix"],
    ),
  },
];

const CLASSES: RuleClass[] = [
  // --- global (0197 STRONG kapsamı + DE) -------------------------------------------------------
  {
    id: "case",
    kind: "accessory",
    surfaces: [
      ...strong(
        ["kilif", "tr", "stem"],
        ["handyhulle", "de", "stem"],
        ["schutzhulle", "de", "stem"],
      ),
      ...CASE_PHRASES,
      ...weak(
        ["case", "en"],
        ["cases", "en"],
        ["cover", "en"],
        ["covers", "en"],
        ["bumper", "en", "stem"],
        ["hulle", "de", "suffix"],
        ["etui", "de", "stem"],
        ["funda", "en", "stem"],
        // Karar 0294: cuzdan/kartlikli telefon kilifi ("Deri Cuzdan MagSafe Telefon Arkasi Kartlik").
        ["kartlik", "tr", "stem"],
        ["telefon arkasi", "tr"],
        ["cuzdan", "tr", "stem"],
      ),
    ],
  },
  {
    id: "screen_protector",
    kind: "accessory",
    surfaces: [
      ...strong(
        ["ekran koruyucu", "tr", "stem"],
        ["ekran koruma", "tr"],
        ["screen protector", "en"],
        ["screen protectors", "en"],
        ["temperli cam ekran", "tr"],
        ["temperli cam koruyucu", "tr", "stem"],
        ["tempered glass screen", "en"],
        ["tempered glass protector", "en", "stem"],
        ["panzerglas", "de", "stem"],
        ["displayschutz", "de", "stem"],
        ["schutzfolie", "de", "stem"],
      ),
      ...weak(["tempered glass", "en"], ["temperli cam", "tr"], ["ekran filmi", "tr"]),
    ],
  },
  {
    id: "cable",
    kind: "accessory",
    surfaces: [
      ...strong(
        ["kablo", "tr", "stem"],
        ["cable", "en"],
        ["cables", "en"],
        ["ladekabel", "de", "stem"],
      ),
      ...weak(["kabel", "de", "suffix"]),
    ],
  },
  {
    id: "charger",
    kind: "accessory",
    surfaces: strong(
      ["charger", "en", "stem"],
      ["sarj aleti", "tr"],
      ["sarj cihazi", "tr"],
      ["sarj kablo", "tr", "stem"],
      ["sarj adaptor", "tr", "stem"],
      ["sarj istasyon", "tr", "stem"],
      ["sarj stand", "tr", "stem"],
      ["ladegerät", "de", "stem"],
      ["netzteil", "de", "stem"],
    ),
  },
  {
    id: "adapter",
    kind: "accessory",
    surfaces: strong(["adaptor", "tr", "stem"], ["adapter", "en"], ["adapters", "en"]),
  },
  {
    id: "holder",
    kind: "accessory",
    surfaces: [
      ...strong(
        ["telefon tutucu", "tr", "stem"],
        ["phone holder", "en"],
        ["phone holders", "en"],
        ["car holder", "en"],
        ["car holders", "en"],
        ["handyhalterung", "de", "stem"],
        ["tutucu stand", "tr", "stem"],
      ),
      ...weak(
        ["tutucu", "tr", "stem"],
        ["holder", "en", "stem"],
        ["stand", "en", "stem"],
        ["mount", "en", "stem"],
      ),
    ],
  },
  {
    id: "spare_part",
    kind: "part",
    surfaces: strong(
      ["yedek parca", "tr", "stem"],
      ["replacement", "en"],
      ["spare", "en"],
      ["ersatzteil", "de", "stem"],
    ),
  },
  {
    id: "accessory",
    kind: "accessory",
    surfaces: strong(
      ["aksesuar", "tr", "stem"],
      ["accessor", "en", "stem"],
      ["zubehor", "de", "stem"],
    ),
  },
  // --- tur bagli -----------------------------------------------------------------------------
  {
    id: "filter",
    kind: "part",
    surfaces: weak(["filtre", "tr", "stem"], ["filter", "en", "stem"]),
  },
  {
    id: "hose",
    kind: "part",
    surfaces: weak(["hortum", "tr", "stem"], ["hose", "en", "stem"], ["schlauch", "de", "stem"]),
  },
  {
    id: "dust_bag",
    kind: "consumable",
    surfaces: weak(
      ["toz torba", "tr", "stem"],
      ["torba", "tr", "stem"],
      ["dust bag", "en", "stem"],
      ["beutel", "de", "suffix"],
    ),
  },
  {
    id: "brush",
    kind: "part",
    surfaces: weak(["firca", "tr", "stem"], ["brush", "en", "stem"], ["burste", "de", "stem"]),
  },
  {
    id: "battery_shell",
    kind: "part",
    surfaces: weak(
      ["battery box", "en", "stem"],
      ["battery case", "en", "stem"],
      ["pil kutu", "tr", "stem"],
      ["kutu", "tr", "stem"],
      ["shell", "en"],
      ["devre kart", "tr", "stem"],
      ["circuit board", "en", "stem"],
      ["pcb", "en"],
      ["modul", "tr", "stem"],
      ["diy", "en"],
    ),
  },
  {
    id: "sample",
    kind: "sample",
    surfaces: weak(
      ["numune", "tr", "stem"],
      ["sample", "en", "stem"],
      ["tester", "en", "stem"],
      ["vial", "en", "stem"],
      ["probe", "de", "suffix"],
    ),
  },
  {
    id: "empty_bottle",
    kind: "empty_container",
    surfaces: weak(
      ["sise", "tr", "stem"],
      ["bottle", "en", "stem"],
      ["atomizer", "en", "stem"],
      ["atomiser", "en", "stem"],
      ["flakon", "tr", "stem"],
      ["zerstauber", "de", "stem"],
      ["dispenser", "en", "stem"],
      ["syringe", "en", "stem"],
      ["cosmetic container", "en", "stem"],
    ),
  },
  {
    id: "slipcover",
    kind: "cover",
    surfaces: weak(
      ["ortu", "tr", "stem"],
      ["slipcover", "en", "stem"],
      ["cover", "en"],
      ["covers", "en"],
      ["bezug", "de", "stem"],
      ["husse", "de", "stem"],
      ["pillowcase", "en", "stem"],
      ["bedspread", "en", "stem"],
      ["quilt", "en", "stem"],
      ["mural", "en", "stem"],
      ["wallpaper", "en", "stem"],
      ["background wall", "en", "stem"],
    ),
  },
  {
    id: "spare_leg",
    kind: "part",
    surfaces: weak(
      ["ayak", "tr"],
      ["ayagi", "tr"],
      ["ayaklari", "tr"],
      ["leg", "en"],
      ["legs", "en"],
      ["mobelfuss", "de", "stem"],
    ),
  },
  {
    id: "strap",
    kind: "accessory",
    surfaces: weak(
      ["kordon", "tr", "stem"],
      ["kayis", "tr", "stem"],
      ["strap", "en", "stem"],
      ["band", "en"],
      ["bands", "en"],
      ["armband", "de", "stem"],
    ),
  },
  {
    id: "ear_pad",
    kind: "part",
    surfaces: weak(
      ["sunger", "tr", "stem"],
      ["ped", "tr", "stem"],
      ["earpad", "en", "stem"],
      ["ear pad", "en", "stem"],
      ["cushion", "en", "stem"],
      ["ohrpolster", "de", "stem"],
    ),
  },
  {
    id: "battery",
    kind: "part",
    surfaces: weak(
      ["batarya", "tr", "stem"],
      ["battery", "en"],
      ["batteries", "en"],
      ["pil", "tr"],
      ["pili", "tr"],
      ["akku", "de", "stem"],
    ),
  },
  {
    id: "bag",
    kind: "accessory",
    surfaces: weak(
      ["canta", "tr", "stem"],
      ["bag", "en"],
      ["bags", "en"],
      ["backpack", "en", "stem"],
      ["rucksack", "en", "stem"],
      ["sleeve", "en", "stem"],
      ["tasche", "de", "suffix"],
    ),
  },
  {
    id: "camera_lens",
    kind: "accessory",
    surfaces: weak(
      ["lens", "en"],
      ["lenses", "en"],
      ["objektif", "tr", "stem"],
      ["objektiv", "de", "stem"],
    ),
  },
  {
    id: "lens_cap",
    kind: "accessory",
    surfaces: weak(
      ["kapak", "tr", "stem"],
      ["lens cap", "en", "stem"],
      ["lens hood", "en", "stem"],
    ),
  },
  {
    id: "propeller",
    kind: "part",
    surfaces: weak(
      ["pervane", "tr", "stem"],
      ["propeller", "en", "stem"],
      ["prop guard", "en", "stem"],
    ),
  },
  // Parca siniflari `word` yuzeyleriyle: "vidalama", "tekerlekli", "standart" parca degildir.
  {
    id: "cooler",
    kind: "accessory",
    surfaces: weak(
      ["sogutucu", "tr"],
      ["sogutucusu", "tr"],
      ["cooler", "en"],
      ["cooling pad", "en"],
    ),
  },
  {
    id: "stand",
    kind: "accessory",
    surfaces: weak(["stand", "en"], ["standi", "tr"], ["destegi", "tr"], ["sehpasi", "tr"]),
  },
  {
    id: "screw",
    kind: "part",
    surfaces: weak(
      ["vida", "tr"],
      ["vidasi", "tr"],
      ["vidalari", "tr"],
      ["screw", "en"],
      ["screws", "en"],
    ),
  },
  {
    id: "wheel",
    kind: "part",
    surfaces: weak(
      ["tekerlek", "tr"],
      ["tekerlegi", "tr"],
      ["tekerlekleri", "tr"],
      ["teker", "tr"],
      ["tekeri", "tr"],
      ["wheel", "en"],
      ["wheels", "en"],
    ),
  },
  {
    id: "machine_part",
    kind: "part",
    surfaces: weak(
      ["conta", "tr"],
      ["contasi", "tr"],
      ["rulman", "tr"],
      ["rulmani", "tr"],
      ["kayis", "tr"],
      ["kayisi", "tr"],
      ["komuru", "tr"],
      ["bicak", "tr"],
      ["bicagi", "tr"],
      ["disli", "tr"],
      ["dislisi", "tr"],
      ["gasket", "en"],
      ["bearing", "en"],
    ),
  },
  // --- yalniz phone: yedek parca ve aksesuar ifadeleri (hepsi weak; global degil) -------------
  // Tek basina "kamera", "ekran", "hoparlor", "sim" yok: telefon basliginda ozelliktir.
  {
    id: "screen_part",
    kind: "part",
    surfaces: weak(
      ["ekran modul", "tr", "stem"],
      ["yedek ekran", "tr"],
      ["yedek ekrani", "tr"],
      ["digitizer", "en", "stem"],
      ["screen assembly", "en", "stem"],
      ["lcd assembly", "en", "stem"],
      ["display assembly", "en", "stem"],
    ),
  },
  {
    id: "back_cover",
    kind: "part",
    surfaces: weak(
      ["arka kapagi", "tr"],
      ["yedek arka kapak", "tr"],
      ["rear housing", "en", "stem"],
      ["back housing", "en", "stem"],
      ["battery door", "en", "stem"],
    ),
  },
  {
    id: "charge_port",
    kind: "part",
    surfaces: weak(
      ["sarj soket", "tr", "stem"],
      ["sarj bord", "tr", "stem"],
      ["charging board", "en", "stem"],
      ["charging port board", "en", "stem"],
      ["charging port flex", "en", "stem"],
      ["charging flex", "en", "stem"],
      ["dock connector", "en", "stem"],
    ),
  },
  {
    id: "camera_module",
    kind: "part",
    surfaces: weak(["yedek kamera", "tr"], ["yedek kamerasi", "tr"]),
  },
  {
    id: "sim_tray",
    kind: "part",
    surfaces: weak(
      ["sim tepsi", "tr", "stem"],
      ["sim kart tepsi", "tr", "stem"],
      ["sim tray", "en", "stem"],
      ["sim card tray", "en", "stem"],
    ),
  },
  {
    id: "speaker_part",
    kind: "part",
    surfaces: weak(
      ["ahize hoparlor", "tr", "stem"],
      ["yedek hoparlor", "tr", "stem"],
      ["earpiece speaker", "en", "stem"],
      ["ear speaker", "en", "stem"],
    ),
  },
  {
    id: "internal_flex",
    kind: "part",
    surfaces: weak(
      ["tusu flex", "tr", "stem"],
      ["anten flex", "tr", "stem"],
      ["anakart flex", "tr", "stem"],
      ["power flex", "en", "stem"],
      ["volume flex", "en", "stem"],
      ["button flex", "en", "stem"],
      ["antenna flex", "en", "stem"],
      ["motherboard flex", "en", "stem"],
      ["mainboard flex", "en", "stem"],
      ["main flex", "en", "stem"],
    ),
  },
  {
    id: "repair_tool",
    kind: "accessory",
    surfaces: weak(
      ["tamir seti", "tr", "stem"],
      ["tamir kiti", "tr", "stem"],
      ["tamir aleti", "tr"],
      ["repair tool", "en", "stem"],
      ["repair kit", "en", "stem"],
      ["opening tool", "en", "stem"],
      ["reballing", "en", "stem"],
      ["desoldering", "en", "stem"],
      ["preheating platform", "en", "stem"],
      ["heating platform", "en", "stem"],
      ["screen separator", "en", "stem"],
      ["tin planting", "en", "stem"],
      ["solder paste", "en", "stem"],
    ),
  },
  {
    id: "phone_charm",
    kind: "accessory",
    surfaces: weak(["susu", "tr"], ["askisi", "tr"], ["lanyard", "en", "stem"]),
  },
  {
    id: "game_trigger",
    kind: "accessory",
    surfaces: weak(
      ["oyun tetigi", "tr", "stem"],
      ["oyun tetik", "tr", "stem"],
      ["pubg trigger", "en", "stem"],
      ["pubg game trigger", "en", "stem"],
      ["mobile game trigger", "en", "stem"],
    ),
  },
  {
    id: "phone_housing",
    kind: "part",
    surfaces: weak(["yedek kasa", "tr"], ["yedek kasasi", "tr"]),
  },
  {
    id: "vibration_motor",
    kind: "part",
    surfaces: weak(
      ["yedek titresim motoru", "tr"],
      ["vibrator flex", "en", "stem"],
      ["vibration motor flex", "en", "stem"],
      ["vibration flex", "en", "stem"],
    ),
  },
  {
    id: "camera_protector",
    kind: "accessory",
    surfaces: weak(
      ["lens koruyucu", "tr", "stem"],
      ["kamera lens koruyucu", "tr", "stem"],
      ["kamera koruyucu", "tr", "stem"],
      ["lens protector", "en", "stem"],
      ["camera protector", "en", "stem"],
    ),
  },
  {
    id: "sim_tool",
    kind: "accessory",
    surfaces: weak(["sim ejector", "en", "stem"], ["sim ignesi", "tr", "stem"]),
  },
  {
    id: "keyboard",
    kind: "accessory",
    surfaces: weak(
      ["klavye", "tr", "stem"],
      ["wireless keyboard", "en", "stem"],
      ["bluetooth keyboard", "en", "stem"],
    ),
  },
  {
    // Karar 0313: klavyenin kendisi olmayan, klavye sozunu baslikta tasiyan urunler (yalniz klavye turunde).
    id: "keyboard_accessory",
    kind: "accessory",
    surfaces: weak(
      ["keycap", "en", "stem"],
      ["key cap", "en", "stem"],
      ["tus kapa", "tr", "stem"],
      ["wrist rest", "en", "stem"],
      ["wrist support", "en", "stem"],
      ["bilek destek", "tr", "stem"],
      ["elbow support", "en", "stem"],
      ["arm rest", "en", "stem"],
      ["armrest", "en", "stem"],
      ["keyboard cover", "en", "stem"],
      ["keyboard skin", "en", "stem"],
      ["keyboard protector", "en", "stem"],
      ["klavye kilif", "tr", "stem"],
      ["klavye koruyucu", "tr", "stem"],
      ["keyboard cleaner", "en", "stem"],
      ["keyboard cleaning", "en", "stem"],
      ["cleaning brush", "en", "stem"],
      ["cleaning kit", "en", "stem"],
      ["air duster", "en", "stem"],
      ["duster", "en", "stem"],
      ["klavye temizle", "tr", "stem"],
      ["klavye fircasi", "tr", "stem"],
      ["switch tester", "en", "stem"],
      ["stabilizer", "en", "stem"],
      // 17 Ara 2026 canli sohbet ("klavye"): baslikta "keyboard" odunc gecen gercek urunler.
      ["positioning plate", "en", "stem"],
      ["positioning board", "en", "stem"],
      ["keyboard plate", "en", "stem"],
      ["sound foam", "en", "stem"],
      ["keyboard foam", "en", "stem"],
      ["poron", "en", "stem"],
      ["keyboard ribbon", "en", "stem"],
      ["switch board", "en", "stem"],
      ["switch grease", "en", "stem"],
      ["switch lube", "en", "stem"],
      ["keyboard lube", "en", "stem"],
      ["switch pad", "en", "stem"],
      ["switches box", "en", "stem"],
      ["switches container", "en", "stem"],
      ["stablizer", "en", "stem"],
      ["clicker", "en", "stem"],
      ["kemane", "tr", "stem"],
      ["hid keyboard", "en", "stem"],
      ["key relief", "en", "stem"],
      ["separation module", "en", "stem"],
      ["dampening pad", "en", "stem"],
      ["sound dampening", "en", "stem"],
      ["weld pcb", "en", "stem"],
      ["keyboard sticker", "en", "stem"],
      ["keyboard film", "en", "stem"],
      ["tear off film", "en", "stem"],
      ["switching tester", "en", "stem"],
      ["gateron", "en", "stem"],
      ["kailh", "en", "stem"],
      ["switch for", "en", "stem"],
      ["switches for", "en", "stem"],
      ["linear switch", "en", "stem"],
      ["tactile switch", "en", "stem"],
      ["magnetic switch", "en", "stem"],
      ["silent switch", "en", "stem"],
      ["desk pad", "en", "stem"],
      ["playmat", "en", "stem"],
      ["extension board", "en", "stem"],
      ["keyboard bracket", "en", "stem"],
      ["keyboard tray", "en", "stem"],
      ["circuit scribe", "en", "stem"],
      ["conductive ink", "en", "stem"],
    ),
  },
  {
    // Karar 0313: dizustu bilgisayarin degisim klavyesi (cihaz parcasi), harici klavye degil.
    id: "laptop_keyboard",
    kind: "part",
    surfaces: weak(
      ["laptop keyboard", "en", "stem"],
      ["notebook keyboard", "en", "stem"],
      ["laptop klavye", "tr", "stem"],
      ["notebook klavye", "tr", "stem"],
      ["dizustu klavye", "tr", "stem"],
      ["replacement keyboard", "en", "stem"],
      ["notespare", "tr", "stem"],
      ["alfamaks", "tr", "stem"],
      ["acer uyumlu", "tr", "stem"],
      ["asus uyumlu", "tr", "stem"],
      ["hp uyumlu", "tr", "stem"],
      ["lenovo uyumlu", "tr", "stem"],
      ["dell uyumlu", "tr", "stem"],
      ["casper uyumlu", "tr", "stem"],
      ["monster uyumlu", "tr", "stem"],
      ["msi uyumlu", "tr", "stem"],
      ["toshiba uyumlu", "tr", "stem"],
      ["keyboard for asus", "en", "stem"],
      ["keyboard for hp", "en", "stem"],
      ["keyboard for dell", "en", "stem"],
      ["keyboard for lenovo", "en", "stem"],
      ["keyboard for acer", "en", "stem"],
      ["keyboard for msi", "en", "stem"],
      ["keyboard for macbook", "en", "stem"],
      ["keyboard for toshiba", "en", "stem"],
      ["keyboard for samsung", "en", "stem"],
      ["keyboard for huawei", "en", "stem"],
      ["klavye tus takimi", "tr", "stem"],
      ["yedek tus", "tr", "stem"],
    ),
  },
  {
    // Karar 0314: mouse'un kendisi olmayan, baslikta "mouse" gecen parca/aksesuar (yalniz mouse turunde).
    id: "mouse_part",
    kind: "part",
    surfaces: weak(
      ["mouse feet", "en", "stem"],
      ["mouse skate", "en", "stem"],
      ["mouse grip", "en", "stem"],
      ["grip tape", "en", "stem"],
      ["mouse bungee", "en", "stem"],
      ["mouse wheel", "en", "stem"],
      ["scroll wheel", "en", "stem"],
      ["micro switch", "en", "stem"],
      ["mouse button", "en", "stem"],
      ["mouse shell", "en", "stem"],
      ["mouse cable", "en", "stem"],
      ["mouse cord", "en", "stem"],
      ["mouse sensor", "en", "stem"],
      ["mouse cover", "en", "stem"],
    ),
  },
  {
    // Gözlüğün kendisi olmayan taşıma/bakım/onarım ürünleri (yalnız gözlük türünde): kutu, kese, bez, zincir,
    // burun pedi, vida. "case"/"kılıf" global `case` sınıfındadır.
    id: "eyewear_accessory",
    kind: "accessory",
    surfaces: weak(
      ["kutu", "tr"],
      ["kutusu", "tr"],
      ["kese", "tr", "stem"],
      ["temizleme bezi", "tr", "stem"],
      ["temizlik bezi", "tr", "stem"],
      ["mikrofiber bez", "tr", "stem"],
      ["zincir", "tr", "stem"],
      ["burun pedi", "tr", "stem"],
      ["burunluk", "tr", "stem"],
      ["glasses box", "en", "stem"],
      ["glasses pouch", "en", "stem"],
      ["glasses chain", "en", "stem"],
      ["glasses cord", "en", "stem"],
      ["glasses strap", "en", "stem"],
      ["glasses holder", "en", "stem"],
      ["eyeglass chain", "en", "stem"],
      ["eyeglass cord", "en", "stem"],
      ["eyeglass holder", "en", "stem"],
      ["eyeglass repair", "en", "stem"],
      ["cleaning cloth", "en", "stem"],
      ["lens cloth", "en", "stem"],
      ["lens cleaner", "en", "stem"],
      ["nose pad", "en", "stem"],
      ["storage box", "en", "stem"],
      ["pouch", "en", "stem"],
      ["lanyard", "en", "stem"],
      ["retainer", "en", "stem"],
    ),
  },
  {
    id: "calculator",
    kind: "accessory",
    surfaces: weak(["calculator", "en", "stem"], ["hesap makinesi", "tr", "stem"]),
  },
  {
    id: "stylus",
    kind: "accessory",
    surfaces: weak(["stylus", "en", "stem"], ["kalem ucu", "tr", "stem"], ["pencil", "en"]),
  },
  // --- diger kategoriler (5 Ara 2026): hepsi weak, tur bagli -----------------------------------
  {
    id: "laptop_part",
    kind: "part",
    surfaces: weak(
      ["cooling fan", "en", "stem"],
      ["cpu fan", "en", "stem"],
      ["lcd top cover", "en", "stem"],
      ["lcd back cover", "en", "stem"],
      ["palmrest", "en", "stem"],
      ["hinge", "en", "stem"],
      ["mentese", "tr", "stem"],
      ["ac adapter", "en", "stem"],
      ["power adapter", "en", "stem"],
      // 6 Ara prod olcumu: anakart, kontrol karti, ekran/parmak izi karti, DC jack parca basliginin
      // buyuk kismi. Yalniz parcayi acikca adlandiran ifadeler; "ram/ssd/klavye/webcam" yok (ozellik sozu).
      ["motherboard", "en", "stem"],
      ["mainboard", "en", "stem"],
      ["anakart", "tr", "stem"],
      ["reader board", "en", "stem"],
      ["button board", "en", "stem"],
      ["controller board", "en", "stem"],
      ["fingerprint board", "en", "stem"],
      ["fingerprint module", "en", "stem"],
      ["power button cable", "en", "stem"],
      ["lcd bezel", "en", "stem"],
      ["bezel sheet", "en", "stem"],
      ["bezel sticker", "en", "stem"],
      ["lcd cable", "en", "stem"],
      ["screen cable", "en", "stem"],
      ["heatsink", "en", "stem"],
      ["heat sink", "en", "stem"],
      ["dc jack", "en", "stem"],
      ["power jack", "en", "stem"],
    ),
  },
  {
    id: "peripheral",
    kind: "accessory",
    surfaces: weak(
      ["mouse", "en"],
      ["mice", "en"],
      ["card reader", "en", "stem"],
      ["docking station", "en", "stem"],
      ["usb hub", "en", "stem"],
      ["numeric keypad", "en", "stem"],
    ),
  },
  {
    id: "desk_pad",
    kind: "accessory",
    surfaces: weak(
      ["mouse pad", "en", "stem"],
      ["mousepad", "en", "stem"],
      ["desk mat", "en", "stem"],
      ["mouse mat", "en", "stem"],
      ["fare pedi", "tr", "stem"],
    ),
  },
  {
    id: "audio_connector",
    kind: "part",
    surfaces: weak(
      ["jack", "en"],
      ["plug", "en"],
      ["socket", "en"],
      ["connector", "en", "stem"],
      ["ear tip", "en", "stem"],
      ["eartip", "en", "stem"],
      ["kulak ucu", "tr", "stem"],
      ["cord", "en"],
      ["converter", "en", "stem"],
      ["sound card", "en", "stem"],
      ["jack board", "en", "stem"],
    ),
  },
  {
    id: "hanger",
    kind: "accessory",
    surfaces: weak(
      ["hanger", "en", "stem"],
      ["hook", "en", "stem"],
      ["askilik", "tr", "stem"],
      ["organizer", "en", "stem"],
    ),
  },
  {
    id: "watch_dock",
    kind: "accessory",
    surfaces: weak(
      ["charging dock", "en", "stem"],
      ["charger dock", "en", "stem"],
      ["charging cradle", "en", "stem"],
      ["dock station", "en", "stem"],
      ["sarj dock", "tr", "stem"],
    ),
  },
  {
    id: "vacuum_part",
    kind: "part",
    surfaces: weak(
      ["mop pad", "en", "stem"],
      ["mop cloth", "en", "stem"],
      ["mop bez", "tr", "stem"],
      ["roller", "en", "stem"],
      ["water tank", "en", "stem"],
      ["su tank", "tr", "stem"],
      ["hepa", "en"],
      ["solenoid", "en", "stem"],
      ["brazed", "en", "stem"],
      ["stimulator", "en", "stem"],
      ["vibrator", "en", "stem"],
      ["suction cup", "en", "stem"],
    ),
  },
  {
    id: "camera_repair",
    kind: "part",
    surfaces: weak(
      ["repair part", "en", "stem"],
      ["flex cable", "en", "stem"],
      ["damping cushion", "en", "stem"],
      ["arca", "en"],
      ["sticker", "en", "stem"],
      ["skin", "en"],
      ["gimbal", "en", "stem"],
    ),
  },
  {
    id: "decal",
    kind: "accessory",
    surfaces: weak(
      ["decal", "en", "stem"],
      ["self adhesive", "en", "stem"],
      ["water bottle", "en", "stem"],
    ),
  },
  {
    id: "pb_bag",
    kind: "accessory",
    surfaces: weak(["storage bag", "en", "stem"]),
  },
  {
    id: "tablet_touch",
    kind: "part",
    surfaces: weak(["capacitive touch", "en", "stem"]),
  },
  {
    id: "tripod",
    kind: "accessory",
    surfaces: strong(["tripod", "en", "stem"], ["tripot", "tr", "stem"]),
  },
  {
    id: "camera_mount",
    kind: "accessory",
    surfaces: weak(
      ["mount", "en", "stem"],
      ["bracket", "en", "stem"],
      ["braket", "tr", "stem"],
      ["clamp", "en", "stem"],
      ["cage", "en"],
    ),
  },
];

const GLOBAL_CLASSES = [
  "case",
  "screen_protector",
  "cable",
  "charger",
  "adapter",
  "holder",
  "spare_part",
  "accessory",
];

const TYPE_CLASSES: Record<string, string[]> = {
  phone: [
    "case",
    "screen_protector",
    "holder",
    "stand",
    "tripod",
    "bag",
    "camera_mount",
    "battery",
    "screen_part",
    "back_cover",
    "charge_port",
    "camera_module",
    "sim_tray",
    "speaker_part",
    "internal_flex",
    "repair_tool",
    "phone_charm",
    "game_trigger",
    "phone_housing",
    "vibration_motor",
    "camera_protector",
    "sim_tool",
    "cooler",
  ],
  tablet: [
    "case",
    "screen_protector",
    "holder",
    "stand",
    "bag",
    "keyboard",
    "stylus",
    "screen_part",
    "back_cover",
    "charge_port",
    "speaker_part",
    "internal_flex",
    "repair_tool",
    "tablet_touch",
  ],
  headphone: ["ear_pad", "case", "audio_connector", "hanger", "stand", "bag"],
  watch: ["strap", "screen_protector", "case", "watch_dock", "stand"],
  laptop: [
    "bag",
    "battery",
    "case",
    "cooler",
    "stand",
    "screw",
    "laptop_part",
    "desk_pad",
    "peripheral",
    "decal",
    "holder",
  ],
  vacuum: ["filter", "hose", "dust_bag", "brush", "wheel", "vacuum_part", "battery"],
  powerbank: ["battery_shell", "case", "pb_bag"],
  // Karar 0313. "peripheral" (mouse) bilerek yok: "klavye mouse seti" gercek klavye urunudur.
  keyboard: ["desk_pad", "decal", "keyboard_accessory", "laptop_keyboard", "calculator"],
  // Karar 0314: "keyboard" ve "peripheral" (klavye mouse seti) bilerek yok.
  mouse: ["desk_pad", "decal", "mouse_part"],
  eyewear: ["case", "eyewear_accessory"],
  perfume: ["sample", "empty_bottle"],
  sofa: ["slipcover", "spare_leg"],
  camera: [
    "lens_cap",
    "camera_lens",
    "strap",
    "bag",
    "battery",
    "tripod",
    "camera_mount",
    "filter",
    "camera_repair",
  ],
  drone: ["propeller", "battery"],
  machine: ["wheel", "screw", "machine_part"],
};

/**
 * Tur x sinif ciftlerinden `soft_penalty` yerine `conditional_exclude` olanlar. Havuzda yeterli ana urun
 * varsa elenir, yoksa yalniz asagi itilir (bos sonuc uretmez). Laptop aramasinda laptop cantasi ana urun
 * degildir; kullanici "laptop cantasi" yazdiysa sinif `requested` olur ve kural hic uygulanmaz.
 */
const CONDITIONAL_PAIRS = new Set(["laptop:bag"]);

/**
 * Tur x sinif ciftlerinden `hard_exclude` olanlar (karar 0413): sinif yuzeyleri o turde ana urunle karismayacak kadar
 * kesin oldugu icin ana urun sorgusunda her zaman elenir (havuzda ana urun olmasa da listeyi doldurmaz).
 * Yalniz ELLE SECILMIS, ayri ayri olculmus ciftler girer; genel parca/aksesuar tespiti (`isPartOrAccessory`) ve
 * `soft_penalty` siniflari kesin sayilmaz, asagi inmeye devam eder: etiketli kayitta o sinyaller ana urunu de
 * isaretledi ("Bluetooth-compatible" kulaklik, "HEPA Filtreli" supurge, "Lelas Fur" parfum).
 * Kullanici aksesuari acikca isterse ("gozluk kilifi") sinif `requested` olur ve kural hic uygulanmaz.
 */
const HARD_PAIRS = new Set(["eyewear:case", "eyewear:eyewear_accessory"]);

const RULES: NegativeRule[] = [
  ...GLOBAL_CLASSES.map(
    (classId): NegativeRule => ({
      id: `builtin:*:${classId}`,
      typeId: null,
      classId,
      behavior: "soft_penalty",
    }),
  ),
  ...Object.entries(TYPE_CLASSES).flatMap(([typeId, classes]) =>
    classes.map(
      (classId): NegativeRule => ({
        id: `builtin:${typeId}:${classId}`,
        typeId,
        classId,
        behavior: HARD_PAIRS.has(`${typeId}:${classId}`)
          ? "hard_exclude"
          : CONDITIONAL_PAIRS.has(`${typeId}:${classId}`)
            ? "conditional_exclude"
            : "soft_penalty",
        ...(CONDITIONAL_PAIRS.has(`${typeId}:${classId}`) ? { minMainInPool: 10 } : {}),
      }),
    ),
  ),
];

export const BUILTIN_RULE_SNAPSHOT: RuleSnapshot = {
  version: 0,
  source: "builtin",
  types: TYPES,
  classes: CLASSES,
  rules: RULES,
};
