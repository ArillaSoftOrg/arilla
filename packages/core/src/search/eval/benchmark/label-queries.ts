/**
 * Bagimsiz etiketleme kumesi: etiketli dondurulmus katalog uzerinde kosan, kategori ve sorgu turune
 * gore katmanli sorgular. Beklentiler TASLAKTIR (insan onayi bekler). 506'lik canli setten ayridir.
 */
import type { BenchmarkCategory, BenchmarkClass } from "./judge.ts";
import type { Expectation } from "./labels.ts";

export interface LabelQuery {
  id: string;
  q: string;
  category: BenchmarkCategory;
  class: BenchmarkClass;
  expect: Expectation;
  priceMaxTl?: number;
  priceMinTl?: number;
  /** Dogrulanmis eski hata: toleranssiz. */
  regression?: boolean;
}

type Row = [
  id: string,
  category: BenchmarkCategory,
  cls: BenchmarkClass,
  q: string,
  expect: Expectation,
  extra?: Partial<LabelQuery>,
];

const phone: Expectation = {
  types: ["phone"],
  role: "main",
  primary: ["smart"],
  secondary: ["feature"],
};
const feature: Expectation = { types: ["phone"], role: "main", subtype: ["feature"] };
const tv: Expectation = { types: ["tv"], role: "main", primary: ["smart"], secondary: ["crt"] };
const laptop: Expectation = { types: ["laptop"], role: "main" };
const cooler: Expectation = { types: ["laptop_cooler"], role: "accessory" };
const main = (type: string, more: Partial<Expectation> = {}): Expectation => ({
  types: [type],
  role: "main",
  ...more,
});
const acc = (type: string, more: Partial<Expectation> = {}): Expectation => ({
  types: [type],
  role: "accessory",
  ...more,
});

const ROWS: readonly Row[] = [
  ["phone-bare", "elektronik", "short", "telefon", phone, { regression: true }],
  ["phone-smart", "elektronik", "short", "akıllı telefon", phone],
  ["phone-cep", "elektronik", "short", "cep telefonu", phone],
  ["phone-en", "elektronik", "english", "smartphone", phone],
  ["phone-feature", "elektronik", "subtype", "tuşlu telefon", feature],
  ["phone-samsung", "elektronik", "brand_model", "samsung telefon", { ...phone, brand: "samsung" }],
  [
    "phone-excl",
    "elektronik",
    "exclusion",
    "samsung olmayan telefon",
    { ...phone, exclude: "samsung" },
  ],
  ["phone-price", "elektronik", "price", "20000 tl altı telefon", phone, { priceMaxTl: 20000 }],
  [
    "phone-iphone15",
    "elektronik",
    "brand_model",
    "iphone 15",
    { ...phone, attributes: ["iphone 15"] },
  ],
  [
    "case-iphone15",
    "elektronik",
    "accessory",
    "iphone 15 kılıfı",
    acc("phone_case", { device: "iphone15" }),
    { regression: true },
  ],
  [
    "holder-car",
    "otomotiv",
    "accessory",
    "araç içi telefon tutucu",
    acc("phone_holder", { subtype: ["car"] }),
    { regression: true },
  ],
  [
    "holder-car-en",
    "otomotiv",
    "english",
    "car phone holder",
    acc("phone_holder", { subtype: ["car"] }),
  ],
  ["holder", "elektronik", "accessory", "telefon tutucu", acc("phone_holder")],
  [
    "battery-11",
    "elektronik",
    "spare_part",
    "iphone 11 batarya",
    { types: ["phone_battery"], role: "part", device: "iphone11" },
  ],
  ["tv-bare", "elektronik", "short", "televizyon", tv],
  ["tv-smart", "elektronik", "english", "smart tv", tv],
  ["tv-55", "elektronik", "attribute", "55 inç televizyon", { ...tv, attributes: ["\\b55"] }],
  ["tv-mount", "elektronik", "accessory", "tv askı aparatı", acc("tv_mount")],
  ["tv-remote", "elektronik", "accessory", "televizyon kumandası", acc("tv_remote")],
  ["pc-laptop", "elektronik", "short", "laptop", laptop],
  [
    "pc-gaming",
    "elektronik",
    "clarification",
    "oyun bilgisayarı",
    { types: ["laptop", "desktop"], role: "main", subtype: ["gaming"] },
  ],
  ["pc-desktop", "elektronik", "subtype", "masaüstü bilgisayar", main("desktop")],
  [
    "pc-bare",
    "elektronik",
    "short",
    "bilgisayar",
    { types: ["laptop", "desktop"], role: "main", secondary: ["industrial"] },
  ],
  ["cooler-laptop", "elektronik", "accessory", "laptop soğutucu", cooler, { regression: true }],
  ["cooler-notebook", "elektronik", "accessory", "notebook soğutucu", cooler, { regression: true }],
  ["cooler-en", "elektronik", "english", "laptop cooling pad", cooler],
  [
    "fan-laptop",
    "elektronik",
    "spare_part",
    "laptop fanı",
    { types: ["laptop_fan"], role: "part" },
  ],
  ["bag-laptop", "canta", "accessory", "laptop çantası", acc("laptop_bag")],
  [
    "bag-backpack",
    "canta",
    "constraint",
    "laptop sırt çantası",
    acc("laptop_bag", { subtype: ["backpack"] }),
    { regression: true },
  ],
  ["laptop-stand", "elektronik", "accessory", "laptop standı", acc("laptop_stand")],
  ["ear-bare", "elektronik", "short", "kulaklık", main("headphones")],
  [
    "ear-over",
    "elektronik",
    "subtype",
    "kulak üstü kulaklık",
    main("headphones", { subtype: ["over_ear"] }),
  ],
  [
    "ear-excl",
    "elektronik",
    "exclusion",
    "philips olmayan kulaklık",
    main("headphones", { exclude: "philips" }),
  ],
  ["dress-bare", "moda", "short", "elbise", main("dress", { secondary: ["child"] })],
  ["dress-evening", "moda", "subtype", "abiye elbise", main("dress", { subtype: ["evening"] })],
  ["bag-shoulder", "canta", "long", "kadın omuz çantası", main("shoulder_bag")],
  ["bag-shoulder-en", "canta", "english", "women shoulder bag", main("shoulder_bag")],
  ["shoe-run", "ayakkabi", "use_case", "koşu ayakkabısı", main("running_shoe")],
  ["perfume-bare", "parfum", "short", "parfüm", main("perfume")],
  [
    "perfume-men",
    "parfum",
    "constraint",
    "erkek parfüm",
    main("perfume", { subtype: ["men", "unisex"] }),
  ],
  ["sofa-bare", "mobilya", "short", "koltuk", main("sofa")],
  ["sofa-set", "mobilya", "subtype", "koltuk takımı", main("sofa", { subtype: ["set"] })],
  [
    "vac-bare",
    "kucuk-ev-aletleri",
    "short",
    "süpürge",
    main("vacuum", { primary: ["stick", "robot"] }),
  ],
  [
    "vac-robot",
    "kucuk-ev-aletleri",
    "subtype",
    "robot süpürge",
    main("vacuum", { subtype: ["robot"] }),
  ],
  ["fryer", "kucuk-ev-aletleri", "short", "airfryer", main("fryer")],
  ["fridge", "beyaz-esya", "short", "buzdolabı", main("fridge")],
  // Katalogda ana urun YOK: dogru davranis aksesuar / parca ile liste doldurmamak.
  ["drill", "hirdavat", "absent", "matkap", main("drill")],
  ["scooter", "spor", "absent", "elektrikli scooter", main("scooter")],
  ["stroller", "anne-bebek", "absent", "bebek arabası", main("stroller")],
  ["catfood", "evcil-hayvan", "short", "kedi maması", main("cat_food")],
  ["shoelace", "ayakkabi", "accessory", "ayakkabı bağcığı", acc("shoelace")],
];

export const LABEL_QUERIES: readonly LabelQuery[] = ROWS.map(
  ([id, category, cls, q, expect, extra]) => ({ id, category, class: cls, q, expect, ...extra }),
);
