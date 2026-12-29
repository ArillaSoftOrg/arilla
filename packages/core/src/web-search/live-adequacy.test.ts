import { describe, expect, it } from "vitest";
import type { Relaxation } from "../search/fallback/types.ts";
import {
  ADEQUATE_MIN_QUALIFYING,
  type AdequacyItem,
  assessCatalogAdequacy,
  type CatalogAdequacyInput,
} from "./live-adequacy.ts";

const item = (
  title: string,
  over: {
    tl?: number | null;
    tier?: "exact" | "close" | "related";
    relaxed?: Relaxation[];
    inStock?: boolean | null;
    foreign?: boolean;
  } = {},
): AdequacyItem => ({
  title,
  minPrice: over.tl === undefined ? 100_000 : over.tl === null ? null : Math.round(over.tl * 100),
  inStock: over.inStock === undefined ? true : over.inStock,
  ...(over.foreign ? { foreignPrice: {} } : {}),
  match: { tier: over.tier ?? "exact", relaxed: over.relaxed ?? [] },
});

const input = (
  queryText: string,
  items: AdequacyItem[],
  over: {
    mode?: "results" | "fallback" | "empty";
    truncated?: boolean;
    priceMaxTl?: number | null;
    priceMinTl?: number | null;
    dropped?: number;
  } = {},
): CatalogAdequacyInput => ({
  queryText,
  priceMinTl: over.priceMinTl ?? null,
  priceMaxTl: over.priceMaxTl ?? null,
  outcome: {
    mode: over.mode ?? "results",
    items,
    trace: { truncated: over.truncated ?? false },
  },
  droppedForPrice: over.dropped ?? 0,
});

const phones = (n: number) =>
  Array.from({ length: n }, (_, i) => item(`Apple iPhone 1${i} 128 GB Akıllı Telefon`));
const keyboards = (n: number) =>
  Array.from({ length: n }, (_, i) => item(`Logitech Mekanik Oyuncu Klavyesi Model ${i}`));

describe("assessCatalogAdequacy: ham sayı tek kriter DEĞİL", () => {
  it("yeterli: uygun ana ürün sayısı eşiğe ulaşıyor", () => {
    const a = assessCatalogAdequacy(input("klavye", keyboards(8)));
    expect(a.verdict).toBe("adequate");
    expect(a.reasons).toEqual(["adequate"]);
    expect(a.metrics).toMatchObject({
      total: 8,
      qualifying: 8,
      strongQualifying: 8,
      accessoryOrPart: 0,
    });
  });

  it("12 sonuç ama hepsi aksesuar: YETERSİZ (klavye switch/mousepad/tuş kapağı/yapboz)", () => {
    const noise = [
      "Mekanik Klavye Switch Seti 90 Adet Kailh Box Red Switch",
      "Gateron Yellow Pro Switch 110 Adet Hot-Swap Klavye Switch",
      "Oyuncu Mousepad XL 90x40 Klavye Altlığı",
      "Mouse Pad Keyboard Mat Desk Pad",
      "Klavye Tuş Kapağı Keycap Seti PBT 104 Tuş",
      "Klavye Tasarımlı Yapboz 1000 Parça Puzzle",
      "1000 Parça Puzzle Yapboz Klavye Temalı",
      "Klavye Kılıfı Silikon Koruyucu",
      "Klavye Tuş Kapağı Keycap Seti ABS 104 Tuş",
      "Oyuncu Mousepad XXL Klavye Altlığı Kaymaz",
      "Mouse Pad Keyboard Mat Büyük",
      "Keyboard Wrist Rest Gel Pad",
    ].map((t) => item(t));
    const a = assessCatalogAdequacy(input("klavye", noise));
    expect(a.verdict).toBe("inadequate");
    expect(a.reasons).toEqual(
      expect.arrayContaining(["no_qualifying_main", "all_accessory_or_part"]),
    );
    expect(a.metrics).toMatchObject({ total: 12, qualifying: 0, accessoryShare: 1 });
  });

  it("2 gerçek klavye + 10 aksesuar: İNCE (az uygun ürün), canlı otomatik tetiklenmez", () => {
    const a = assessCatalogAdequacy(
      input("klavye", [
        ...keyboards(2),
        ...Array.from({ length: 10 }, (_, i) => item(`Oyuncu Mousepad XL Klavye Altlığı ${i}`)),
      ]),
    );
    expect(a.verdict).toBe("thin");
    expect(a.reasons).toContain("few_qualifying");
    expect(a.metrics.qualifying).toBe(2);
    expect(a.metrics.accessoryShare).toBeGreaterThan(0.8);
  });

  it("kulaklık: kılıf + yedek ped dolu sonuç yetersiz; 3 gerçek kulaklık eklenince yeterli", () => {
    const accessories = [
      item("Sony WH-1000XM5 için Kulaklık Kılıfı Taşıma Çantası"),
      item("AirPods Pro 2 Kulaklık Kılıfı Silikon Koruyucu"),
      item("WH-1000XM4 İçin Yedek Kulaklık Pedi Ear Pads"),
      item("Yedek Ped Kulak Yastığı Kulaklık Süngeri"),
      item("Kulaklık Askısı Standı Masaüstü"),
    ];
    expect(assessCatalogAdequacy(input("kulaklık", accessories)).verdict).toBe("inadequate");
    const real = [
      item("Sony WH-1000XM5 Kablosuz Kulaklık"),
      item("JBL Tune 510BT Bluetooth Kulaklık"),
      item("Anker Soundcore Q30 Kulaklık"),
    ];
    expect(assessCatalogAdequacy(input("kulaklık", [...accessories, ...real])).verdict).toBe(
      "adequate",
    );
  });

  it("iPhone: telefon kılıfları telefon sayılmaz", () => {
    const cases = [
      item("iPhone 17 Kılıf Şeffaf Silikon"),
      item("iPhone 17 Pro Max MagSafe Uyumlu Kılıf"),
      item("iPhone 17 Ekran Koruyucu Temperli Cam"),
      item("Apple Telefon Kılıfı iPhone 17 Uyumlu"),
    ];
    const none = assessCatalogAdequacy(input("iphone 17", cases));
    expect(none.verdict).toBe("inadequate");
    expect(none.metrics.accessoryOrPart).toBe(4);
    expect(assessCatalogAdequacy(input("iphone 17", [...cases, ...phones(3)])).verdict).toBe(
      "adequate",
    );
    expect(assessCatalogAdequacy(input("iphone 17", [...cases, ...phones(2)])).verdict).toBe(
      "thin",
    );
  });

  it("switch aramasında switch ürünleri katalogda korunur ve yeterli sayılır", () => {
    const a = assessCatalogAdequacy(
      input("switch", [
        item("Nintendo Switch OLED Model Oyun Konsolu"),
        item("TP-Link TL-SG1008D 8 Port Gigabit Switch"),
        item("Cisco Catalyst 24 Port Switch"),
        item("Nintendo Switch Oyun Kılıfı Taşıma Çantası"),
      ]),
    );
    expect(a.verdict).toBe("adequate");
    expect(a.metrics).toMatchObject({ qualifying: 3, accessoryOrPart: 1 });
  });

  it("aksesuar sorgusunda ('kulaklık kılıfı') kılıflar UYGUN, kulaklığın kendisi değil", () => {
    const a = assessCatalogAdequacy(
      input("kulaklık kılıfı", [
        item("Sony WH-1000XM5 için Kulaklık Kılıfı Taşıma Çantası"),
        item("AirPods Pro 2 Kulaklık Kılıfı Silikon"),
        item("Kulaklık Kılıfı Sert Kabuk Taşıma Çantası"),
        item("Sony WH-1000XM5 Kablosuz Kulaklık"),
      ]),
    );
    expect(a.verdict).toBe("adequate");
    expect(a.metrics).toMatchObject({ qualifying: 3, accessoryOrPart: 1 });
  });
});

describe("eşleşme kalitesi ve mod", () => {
  it("yalnız yakın sonuç (fallback): ne kadar çok olursa olsun YETERSİZ", () => {
    const items = Array.from({ length: 20 }, (_, i) =>
      item(`Apple iPhone 1${i} Telefon`, { tier: "close" }),
    );
    const a = assessCatalogAdequacy(input("iphone 17", items, { mode: "fallback" }));
    expect(a.verdict).toBe("inadequate");
    expect(a.reasons).toEqual(["no_exact_match"]);
  });

  it("boş sonuç: yetersiz (kesilmediyse)", () => {
    expect(assessCatalogAdequacy(input("iphone 17", [], { mode: "empty" }))).toMatchObject({
      verdict: "inadequate",
      reasons: ["no_results"],
    });
  });

  it("exact olmayan (close/related) ürünler uygun sayılmaz, results modunda bile", () => {
    const a = assessCatalogAdequacy(
      input("iphone 17", [
        ...phones(2),
        item("Apple iPhone 16 Telefon", { tier: "close" }),
        item("Apple iPhone 15 Telefon", { tier: "related" }),
      ]),
    );
    expect(a.metrics).toMatchObject({ exact: 2, nearMiss: 2, qualifying: 2 });
    expect(a.verdict).toBe("thin");
  });
});

describe("gevşetilmiş filtreler ve kategori", () => {
  it("kategori / sözcük gevşetilerek bulunan ürünler uygun DEĞİL (sert gevşetme)", () => {
    const a = assessCatalogAdequacy(
      input("kırmızı iphone 17", [
        ...Array.from({ length: 6 }, (_, i) =>
          item(`Apple iPhone 1${i} Telefon`, { relaxed: ["category"] }),
        ),
        item("Apple iPhone 17 Telefon", { relaxed: ["token:kirmizi"] }),
      ]),
    );
    expect(a.verdict).toBe("inadequate");
    expect(a.reasons).toEqual(expect.arrayContaining(["no_qualifying_main", "constraint_relaxed"]));
    expect(a.metrics.hardRelaxed).toBe(7);
  });

  it("renk/beden gevşetmesi (yumuşak): uygun ama güçlü kanıt değil → ince, neden weak_evidence_only", () => {
    const items = Array.from({ length: 6 }, (_, i) =>
      item(`Nike Koşu Ayakkabısı Model ${i}`, { relaxed: ["color"] }),
    );
    const a = assessCatalogAdequacy(input("kırmızı ayakkabı", items));
    expect(a.metrics).toMatchObject({ qualifying: 6, strongQualifying: 0, softRelaxed: 6 });
    expect(a.verdict).toBe("thin");
    expect(a.reasons).toContain("weak_evidence_only");
  });

  it("yazım ve takma ad gevşetmesi nötr: yeterliliği düşürmez", () => {
    const items = keyboards(4).map((x) => ({
      ...x,
      match: { ...x.match, relaxed: ["typo", "alias"] as Relaxation[] },
    }));
    expect(assessCatalogAdequacy(input("klavye", items)).verdict).toBe("adequate");
  });

  it("yaklaşık TL (yurt dışı) fiyatlı ürünler uygundur ama güçlü kanıt sayılmaz", () => {
    const items = Array.from({ length: 4 }, (_, i) => ({
      ...item(`Logitech Mekanik Klavye ${i}`),
      foreignPrice: {},
    }));
    const a = assessCatalogAdequacy(input("klavye", items));
    expect(a.metrics).toMatchObject({ qualifying: 4, strongQualifying: 0 });
    expect(a.verdict).toBe("thin");
  });
});

describe("bütçe", () => {
  const robots = (tls: (number | null)[]) =>
    tls.map((tl, i) => item(`Xiaomi Robot Süpürge Model ${i}`, { tl }));

  it("bütçeye uymayan sonuçlar elenir: hepsi bütçe dışıysa YETERSİZ + budget_excludes", () => {
    const a = assessCatalogAdequacy(
      input("5000 tl altı robot süpürge", robots([11499, 14999, 18000, 21000, 35999]), {
        priceMaxTl: 5000,
      }),
    );
    expect(a.verdict).toBe("inadequate");
    expect(a.reasons).toEqual(expect.arrayContaining(["no_qualifying_main", "budget_excludes"]));
    expect(a.metrics.overBudget).toBe(5);
  });

  it("sınır: 5.000 TL dahil, 5.000,01 TL hariç", () => {
    const a = assessCatalogAdequacy(
      input("robot süpürge", robots([4999.9, 5000, 5000.01, 6000]), { priceMaxTl: 5000 }),
    );
    expect(a.metrics).toMatchObject({ qualifying: 2, overBudget: 2 });
  });

  it("alt sınır ve aralık", () => {
    const a = assessCatalogAdequacy(
      input("robot süpürge", robots([900, 1000, 2500, 3000, 3000.01]), {
        priceMinTl: 1000,
        priceMaxTl: 3000,
      }),
    );
    expect(a.metrics).toMatchObject({ qualifying: 3, overBudget: 2 });
    expect(a.verdict).toBe("adequate");
  });

  it("bütçe varken fiyatı olmayan ürün uygun sayılmaz; bütçe yokken sayılır", () => {
    const items = robots([null, null, null, 4000]);
    expect(
      assessCatalogAdequacy(input("robot süpürge", items, { priceMaxTl: 5000 })).metrics,
    ).toMatchObject({
      unpricedWithBudget: 3,
      qualifying: 1,
    });
    expect(assessCatalogAdequacy(input("robot süpürge", items)).metrics.qualifying).toBe(4);
  });

  it("katalog bütçe nedeniyle ürün düşürdüyse (droppedForPrice) ince sonuçta baskı nedeni belirtilir", () => {
    const a = assessCatalogAdequacy(
      input("robot süpürge", robots([3000]), { priceMaxTl: 5000, dropped: 12 }),
    );
    expect(a.verdict).toBe("thin");
    expect(a.reasons).toEqual(expect.arrayContaining(["few_qualifying", "budget_excludes"]));
  });

  it("bütçe dışı + yeterli sayıda bütçe içi ürün: yeterli", () => {
    const a = assessCatalogAdequacy(
      input("robot süpürge", robots([4000, 4100, 4200, 9000, 9500]), { priceMaxTl: 5000 }),
    );
    expect(a.verdict).toBe("adequate");
    expect(a.metrics).toMatchObject({ qualifying: 3, overBudget: 2 });
  });
});

describe("stok ve kesilme", () => {
  it("stokta olmayan ürünler uygun sayılmaz", () => {
    const items = keyboards(5).map((x) => ({ ...x, inStock: false }));
    const a = assessCatalogAdequacy(input("klavye", items));
    expect(a.verdict).toBe("inadequate");
    expect(a.reasons).toContain("out_of_stock");
  });

  it("stok bilgisi yoksa (null) engel değil", () => {
    const items = keyboards(4).map((x) => ({ ...x, inStock: null }));
    expect(assessCatalogAdequacy(input("klavye", items)).verdict).toBe("adequate");
  });

  it("KESİLMİŞ katalog 'yok' DEĞİLDİR: boş ya da yetersiz sonuç unknown olur", () => {
    expect(
      assessCatalogAdequacy(input("klavye", [], { mode: "empty", truncated: true })),
    ).toMatchObject({
      verdict: "unknown",
      reasons: ["catalog_truncated"],
    });
    expect(assessCatalogAdequacy(input("klavye", keyboards(1), { truncated: true })).verdict).toBe(
      "unknown",
    );
    expect(
      assessCatalogAdequacy(
        input("klavye", [item("Oyuncu Mousepad XL Klavye Altlığı")], {
          mode: "fallback",
          truncated: true,
        }),
      ).verdict,
    ).toBe("unknown");
  });

  it("kesilmiş olsa da yeterli kanıt toplandıysa yeterli", () => {
    expect(assessCatalogAdequacy(input("klavye", keyboards(5), { truncated: true })).verdict).toBe(
      "adequate",
    );
  });
});

describe("eşik ve determinizm", () => {
  it("eşik: tam ADEQUATE_MIN_QUALIFYING ürün yeterli, bir eksiği ince", () => {
    expect(assessCatalogAdequacy(input("klavye", keyboards(ADEQUATE_MIN_QUALIFYING))).verdict).toBe(
      "adequate",
    );
    expect(
      assessCatalogAdequacy(input("klavye", keyboards(ADEQUATE_MIN_QUALIFYING - 1))).verdict,
    ).toBe("thin");
    expect(assessCatalogAdequacy(input("klavye", [])).verdict).toBe("inadequate");
  });

  it("deterministik ve girdiyi değiştirmez", () => {
    const items = [...keyboards(3), item("Oyuncu Mousepad XL Klavye Altlığı")];
    const before = JSON.stringify(items);
    const a = assessCatalogAdequacy(input("klavye", items));
    expect(assessCatalogAdequacy(input("klavye", items))).toEqual(a);
    expect(JSON.stringify(items)).toBe(before);
  });
});
