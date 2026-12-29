import { describe, expect, it } from "vitest";
import { FOLLOW_UP_COPY } from "../chat/follow-ups.ts";
import { parseLiveRequestText, stripApostropheSuffixes } from "../chat/live-chat.ts";
import { classifyLiveFollowUp } from "../chat/live-followup.ts";
import { extractFacts } from "../clarification/extract.ts";
import { TEST_CONTEXT } from "../clarification/test-fixtures.ts";
import { budgetBoundsTl, parseBudget } from "./budget.ts";
import { BENCHMARK_QUERIES } from "./eval/benchmark/queries.ts";
import { normalizeQueryText } from "./normalize.ts";
import { parseQueryText } from "./parse-query.ts";

/**
 * Ortak bütçe ayrıştırıcının GENEL testleri. Hiçbir kategoriye/ürüne özel durum yoktur: ürün listesi benchmark
 * sorgu kümesinden (çok kategorili, `search/eval/benchmark/queries.ts`) ve bilinçli seçilmiş "riskli ad" listesinden
 * gelir; bütçe ifadeleri şablonlardır. Her (şablon × ürün × konum × sayı biçimi) için iki şey doğrulanır:
 *   1. bütçe doğru okunur (min/max, kuruş);
 *   2. ürün metni BİRE BİR korunur (fiyat ifadesinden artık kalmaz, ürün adından bir şey silinmez).
 */

const collapse = (text: string): string => text.split(/\s+/u).filter(Boolean).join(" ");

/** Ürün adında sayı/birim/"altın" gibi fiyat sanılabilecek parçalar taşıyan, kategori çeşitli adlar. */
const RISKY_PRODUCTS = [
  "iphone 15 pro 256 gb",
  "galaxy s24 ultra",
  "10000 mah powerbank",
  "55 inç tv",
  "rtx 4060 laptop",
  "16 gb ram laptop",
  "500 ml termos",
  "1.5 lt su şişesi",
  "2 kg whey protein",
  "42 numara spor ayakkabı",
  "beden 38 elbise",
  "3 kişilik çadır",
  "22 ayar altın bilezik",
  "14 ayar altın kolye",
  "altın kaplama yüzük",
  "3 altılı set",
  "4 altı köşeli masa",
  "24 altlık",
  "üstü açık araba oyuncağı",
  "airpods pro 2",
  "playstation 5 kol",
  "xiaomi 14t 5g",
  "100 adet kapsül",
  "stanley termos 1 litre",
  "nemlendirici yüz kremi",
  "gaming laptop",
  "kadın basic tişört",
];

/** Benchmark kümesinden bütçe içermeyen sorgular (kategori çeşitliliği buradan gelir). */
const BENCHMARK_PRODUCTS = [
  ...new Set(
    BENCHMARK_QUERIES.map((query) => normalizeQueryText(query.q)).filter(
      (text) => !parseBudget(text).found,
    ),
  ),
];

const PRODUCTS = [...new Set([...RISKY_PRODUCTS.map(normalizeQueryText), ...BENCHMARK_PRODUCTS])];

type Expected = { min: number | null; max: number | null };
/** `n`: yazılı tutar, `v`: TL değeri. */
type Phrase = {
  name: string;
  text: (n: string, v: number) => string;
  expect: (v: number) => Expected;
};

const phrases: Phrase[] = [
  { name: "N altında", text: (n) => `${n} altında`, expect: (v) => ({ min: null, max: v }) },
  { name: "N altı", text: (n) => `${n} altı`, expect: (v) => ({ min: null, max: v }) },
  { name: "N TL altında", text: (n) => `${n} TL altında`, expect: (v) => ({ min: null, max: v }) },
  {
    name: "N tl altındaki",
    text: (n) => `${n} tl altındaki`,
    expect: (v) => ({ min: null, max: v }),
  },
  { name: "N₺ altı", text: (n) => `${n}₺ altı`, expect: (v) => ({ min: null, max: v }) },
  {
    name: "N lira altında",
    text: (n) => `${n} lira altında`,
    expect: (v) => ({ min: null, max: v }),
  },
  {
    name: "N TL'nin altında",
    text: (n) => `${n} TL'nin altında`,
    expect: (v) => ({ min: null, max: v }),
  },
  { name: "N TL altına", text: (n) => `${n} TL altına`, expect: (v) => ({ min: null, max: v }) },
  { name: "N TL üstünde", text: (n) => `${n} TL üstünde`, expect: (v) => ({ min: v, max: null }) },
  { name: "N TL üzeri", text: (n) => `${n} TL üzeri`, expect: (v) => ({ min: v, max: null }) },
  {
    name: "N TL üzerinde",
    text: (n) => `${n} TL üzerinde`,
    expect: (v) => ({ min: v, max: null }),
  },
  {
    name: "N TL ve üzeri",
    text: (n) => `${n} TL ve üzeri`,
    expect: (v) => ({ min: v, max: null }),
  },
  { name: "N üstü", text: (n) => `${n} üstü`, expect: (v) => ({ min: v, max: null }) },
  {
    name: "en fazla N TL",
    text: (n) => `en fazla ${n} TL`,
    expect: (v) => ({ min: null, max: v }),
  },
  { name: "en çok N", text: (n) => `en çok ${n}`, expect: (v) => ({ min: null, max: v }) },
  {
    name: "maksimum N TL",
    text: (n) => `maksimum ${n} TL`,
    expect: (v) => ({ min: null, max: v }),
  },
  { name: "bütçem N TL", text: (n) => `bütçem ${n} TL`, expect: (v) => ({ min: null, max: v }) },
  { name: "en az N TL", text: (n) => `en az ${n} TL`, expect: (v) => ({ min: v, max: null }) },
  { name: "minimum N", text: (n) => `minimum ${n}`, expect: (v) => ({ min: v, max: null }) },
  {
    name: "N TL'ye kadar",
    text: (n) => `${n} TL'ye kadar`,
    expect: (v) => ({ min: null, max: v }),
  },
  {
    name: "N TL'yi geçmesin",
    text: (n) => `${n} TL'yi geçmesin`,
    expect: (v) => ({ min: null, max: v }),
  },
  {
    name: "N TL'yi aşmasın",
    text: (n) => `${n} TL'yi aşmasın`,
    expect: (v) => ({ min: null, max: v }),
  },
  { name: "100-N arası", text: (n) => `100-${n} arası`, expect: (v) => ({ min: 100, max: v }) },
  {
    name: "100 ile N TL arasında",
    text: (n) => `100 ile ${n} TL arasında`,
    expect: (v) => ({ min: 100, max: v }),
  },
  {
    name: "100 TL ile N TL arası",
    text: (n) => `100 TL ile ${n} TL arası`,
    expect: (v) => ({ min: 100, max: v }),
  },
];

/** Yazılış biçimleri: düz, binlik noktalı, "bin" sözcüğü. */
const AMOUNTS: { written: string; value: number }[] = [
  { written: "600", value: 600 },
  { written: "1500", value: 1500 },
  { written: "1.500", value: 1500 },
  { written: "25.000", value: 25000 },
  { written: "5 bin", value: 5000 },
];

type Position = "prefix" | "suffix" | "middle";
const POSITIONS: Position[] = ["prefix", "suffix", "middle"];

/**
 * Bütçe ifadesinin HEMEN ardından ürün adının kendisi bir fiyat bağlacıyla başlıyorsa ("600 TL" + "altı köşeli masa")
 * metin gerçekten belirsizdir: "600 TL altı" bütçe okunur. Bu birleşimler matristen çıkarılır; kural ayrıca
 * "bağlaç kazanır" testinde kilitlidir.
 */
const CONNECTOR_TOKENS = new Set([
  "altı",
  "altında",
  "altındaki",
  "altına",
  "üstü",
  "üstünde",
  "üzeri",
  "üzerinde",
  "kadar",
  "arası",
  "arasında",
]);

/** Para birimsiz bütçenin ("en çok 600") hemen ardından ürün adının ölçü birimi gelirse ("600 mah") ölçüdür, fiyat değil. */
const MEASURE_TOKENS = new Set([
  "gb",
  "tb",
  "mb",
  "ml",
  "cl",
  "lt",
  "l",
  "litre",
  "kg",
  "gr",
  "g",
  "mg",
  "cm",
  "mm",
  "m",
  "metre",
  "mah",
  "wh",
  "w",
  "kw",
  "hz",
  "watt",
  "inç",
  "inc",
  "inch",
  "adet",
  "parça",
  "kişilik",
  "katlı",
  "numara",
  "beden",
  "ay",
  "yıl",
  "yaş",
  "derece",
]);

function compose(product: string, budget: string, position: Position): string | null {
  const tokens = product.split(" ");
  const following =
    position === "prefix" ? tokens[0] : position === "middle" ? tokens[1] : undefined;
  if (following !== undefined && CONNECTOR_TOKENS.has(following)) return null;
  const bareAmount = !/tl|₺|lira/u.test(budget);
  if (
    bareAmount &&
    following !== undefined &&
    MEASURE_TOKENS.has(following.split("-")[0] ?? following)
  )
    return null;
  if (position === "prefix") return `${budget} ${product}`;
  if (position === "suffix" || tokens.length < 2) return `${product} ${budget}`;
  return `${tokens[0]} ${budget} ${tokens.slice(1).join(" ")}`;
}

const kurus = (tl: number | null): number | null => (tl === null ? null : tl * 100);

describe("parseBudget: şablon × ürün × konum × sayı biçimi matrisi", () => {
  it("ürün çeşitliliği yeterli (benchmark kümesi + riskli adlar)", () => {
    expect(PRODUCTS.length).toBeGreaterThan(100);
  });

  for (const phrase of phrases) {
    it(`${phrase.name}: bütçe doğru, ürün metni bire bir korunur`, () => {
      const failures: string[] = [];
      for (const amount of AMOUNTS) {
        // "100-N arası" biçimlerinde N yalnız üst sınırdır; "5 bin" ancak binlik normalizasyonuyla okunur.
        if (phrase.name.startsWith("100") && amount.value <= 100) continue;
        for (const product of PRODUCTS) {
          for (const position of POSITIONS) {
            const composed = compose(product, phrase.text(amount.written, amount.value), position);
            if (composed === null) continue;
            const input = normalizeQueryText(composed);
            const parsed = parseBudget(input);
            const want = phrase.expect(amount.value);
            const productTokens = collapse(product);
            if (
              parsed.minKurus !== kurus(want.min) ||
              parsed.maxKurus !== kurus(want.max) ||
              collapse(parsed.text) !== productTokens
            ) {
              failures.push(
                `${JSON.stringify(input)} -> min=${parsed.minKurus} max=${parsed.maxKurus} text=${JSON.stringify(collapse(parsed.text))}`,
              );
            }
          }
        }
      }
      expect(failures.slice(0, 5)).toEqual([]);
      expect(failures).toHaveLength(0);
    });
  }
});

describe("parseBudget: değişmezler", () => {
  it("bütçe içermeyen ürün adları aynen kalır (found=false, metin değişmez)", () => {
    const changed = PRODUCTS.filter((product) => {
      const parsed = parseBudget(product);
      return parsed.found || parsed.text !== product || parsed.spans.length > 0;
    });
    expect(changed).toEqual([]);
  });

  it("idempotent: kalan metinde ikinci bir bütçe bulunmaz", () => {
    const failures: string[] = [];
    for (const phrase of phrases) {
      for (const product of PRODUCTS.slice(0, 60)) {
        const parsed = parseBudget(normalizeQueryText(`${product} ${phrase.text("600", 600)}`));
        if (parseBudget(parsed.text).found) failures.push(`${product} / ${phrase.name}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it("uzunluk korunur: text ve rest girdiyle aynı uzunlukta, aralıklar girdi indeksidir", () => {
    for (const phrase of phrases) {
      const input = normalizeQueryText(`rtx 4060 laptop ${phrase.text("25.000", 25000)} siyah`);
      const parsed = parseBudget(input);
      expect(parsed.text).toHaveLength(input.length);
      expect(parsed.rest).toHaveLength(input.length);
      for (const span of parsed.spans) {
        expect(parsed.text.slice(span.start, span.end).trim()).toBe("");
        expect(input.slice(span.start, span.end).trim()).not.toBe("");
      }
    }
  });

  it("çıplak sayı yalnız yeterince büyükse fiyattır; para birimiyle her tutar kabul edilir", () => {
    expect(parseBudget("termos 50 altında").found).toBe(false);
    expect(parseBudget("termos 50 tl altında")).toMatchObject({ maxKurus: 5000, found: true });
    expect(parseBudget("termos 100 altında")).toMatchObject({ maxKurus: 10000, found: true });
    expect(parseBudget("termos 99 altında").found).toBe(false);
  });

  it("birden çok bütçe ifadesinde sonuncusu kazanır ve hepsi tüketilir", () => {
    const parsed = parseBudget("laptop 20000 altında 30000 altında siyah");
    expect(parsed.maxKurus).toBe(3_000_000);
    expect(collapse(parsed.text)).toBe("laptop siyah");
  });

  it("çıplak 'N liraya / N TL'ye / N liralık' yalnız istenirse tavandır", () => {
    expect(parseBudget("500 tl'ye hediye").found).toBe(false);
    const parsed = parseBudget("500 tl'ye hediye", { ceilingFromBareAmount: true });
    expect(parsed).toMatchObject({ maxKurus: 50000, found: true });
    expect(collapse(parsed.text)).toBe("hediye");
  });

  it("budgetBoundsTl kuruşu TL'ye çevirir", () => {
    expect(budgetBoundsTl(parseBudget("laptop 100-600 tl arası"))).toEqual({
      minTl: 100,
      maxTl: 600,
    });
    expect(budgetBoundsTl(parseBudget("laptop"))).toEqual({ minTl: null, maxTl: null });
  });
});

describe("parseBudget: fiyat OLMAYAN ifadeler (beden, kapasite, ölçü, model, altın, altılı)", () => {
  const decoys = [
    "22 altın bilezik",
    "14 altın kolye",
    "altın kaplama yüzük 18 ayar",
    "3 altılı set",
    "4 altı köşeli masa",
    "24 altlık",
    "6 altı kişilik sofra",
    "4 üstü açık araba oyuncağı",
    "en az 8 gb ram laptop",
    "en az 8gb ram laptop",
    "en az 256 gb ssd",
    "en fazla 500 ml termos",
    "en fazla 2000 mah powerbank",
    "maksimum 55 inç tv",
    "minimum 2 kg whey",
    "en az 3 kişilik çadır",
    "en az 42 numara ayakkabı",
    "iphone 15 pro max 256 gb",
    "s24 altı",
    "rtx 4060 8 gb",
    "3,5 altı",
    "xiaomi 14t 5g 12 gb 512 gb",
    "55 inç 4k tv",
    "100 adet kapsül",
    "5 kadar",
    "numara 40 ayakkabı",
  ];
  for (const text of decoys) {
    it(`fiyat sayılmaz: ${text}`, () => {
      const parsed = parseBudget(normalizeQueryText(text));
      expect(parsed.found).toBe(false);
      expect(parsed.text).toBe(normalizeQueryText(text));
    });
  }

  it("fiyat ifadesi ürün adındaki sayıyı yutmaz", () => {
    const parsed = parseBudget("iphone 15 pro 256 gb 50000 tl altında");
    expect(parsed.maxKurus).toBe(5_000_000);
    expect(collapse(parsed.text)).toBe("iphone 15 pro 256 gb");
    const laptop = parseBudget("16 gb ram 1 tb ssd laptop en fazla 40.000 tl");
    expect(laptop.maxKurus).toBe(4_000_000);
    expect(collapse(laptop.text)).toBe("16 gb ram 1 tb ssd laptop");
  });
});

/**
 * Tüm tüketiciler AYNI bütçeyi okur: katalog soru-cevabı, katalog arama ayrıştırıcısı, canlı internet araması ve
 * takip mesajı. Eskiden her biri ayrı kalıp setiydi ve "altında" canlı yolda "nda"yı ürün adına bırakıyordu.
 */
describe("tüm arama yollarında aynı bütçe", () => {
  const catalogLexicon: never[] = [];
  const sample = ["laptop", "nemlendirici yüz kremi", "iphone 15 pro 256 gb", "kadın sneaker"];

  for (const phrase of phrases) {
    it(`${phrase.name}: ortak ayrıştırıcı = netleştirme = katalog arama = canlı arama`, () => {
      const failures: string[] = [];
      for (const product of sample) {
        const text = normalizeQueryText(`${product} ${phrase.text("1.500", 1500)}`);
        const shared = parseBudget(text, { ceilingFromBareAmount: true });
        const want = phrase.expect(1500);
        const facts = extractFacts(text, TEST_CONTEXT).budget;
        const query = parseQueryText(text, catalogLexicon).filters;
        const live = parseLiveRequestText(
          `İnternette ${product} ${stripApostropheSuffixes(phrase.text("1.500", 1500))} ara`,
        );
        const checks: [string, number | null | undefined, number | null | undefined][] = [
          ["ortak.min", shared.minKurus, kurus(want.min)],
          ["ortak.max", shared.maxKurus, kurus(want.max)],
          ["netleştirme.min", facts?.minKurus ?? null, kurus(want.min)],
          ["netleştirme.max", facts?.maxKurus ?? null, kurus(want.max)],
          ["katalog.min", query.price_min ?? null, kurus(want.min)],
          ["katalog.max", query.price_max ?? null, kurus(want.max)],
          ["canlı.min", live.priceMinTl, want.min],
          ["canlı.max", live.priceMaxTl, want.max],
        ];
        for (const [name, got, expected] of checks) {
          if (got !== expected) failures.push(`${product} / ${name}: ${got} != ${expected}`);
        }
        if (live.product !== product) failures.push(`${product} / canlı ürün: ${live.product}`);
      }
      expect(failures).toEqual([]);
    });
  }

  it("takip mesajı: tek başına bütçe ifadesi süzgeçtir, ürün adı varsa süzgeç sayılmaz", () => {
    for (const phrase of phrases) {
      const filter = classifyLiveFollowUp(phrase.text("3000", 3000));
      expect(filter, phrase.name).toMatchObject({ kind: "filter" });
      const want = phrase.expect(3000);
      expect(filter, phrase.name).toMatchObject({ minTl: want.min, maxTl: want.max });
      expect(classifyLiveFollowUp(`kulaklık ${phrase.text("3000", 3000)}`), phrase.name).toBeNull();
    }
  });
});

describe("ürünün kendi ürettiği bütçe metinleri geri okunur", () => {
  it.each([99, 250, 1000, 31000, 125000])("takip önerisi etiketi: %i TL", (amount) => {
    const label = normalizeQueryText(FOLLOW_UP_COPY.budget(amount));
    const parsed = parseBudget(label);
    expect(parsed.maxKurus).toBe(amount * 100);
    expect(collapse(parsed.text)).toBe("göster");
    expect(parseLiveRequestText(label).priceMaxTl).toBe(amount);
  });
});
