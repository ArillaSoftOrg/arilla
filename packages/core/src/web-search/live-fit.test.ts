import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assessLiveFit, fitLiveProducts, type LiveFitOptions } from "./live-fit.ts";
import {
  LIVE_PROVIDER_SERPAPI,
  type LiveListedOffer,
  type LiveProduct,
  liveOfferId,
  liveProductId,
} from "./live-types.ts";

interface OfferSpec {
  title: string;
  seller?: string;
  /** TL; `null` = fiyat yok. */
  tl: number | null;
}

let seq = 0;
/** Test ürünü: gerçek tipler, sentetik içerik. Her teklif kendi başlığını taşır. */
function product(...offers: OfferSpec[]): LiveProduct {
  const providerProductId = `fit${++seq}`.padEnd(8, "0");
  const id = liveProductId(LIVE_PROVIDER_SERPAPI, providerProductId);
  const listed: LiveListedOffer[] = offers.map((o, i) => ({
    id: liveOfferId(id, `magaza${i}`, o.title),
    title: o.title,
    seller: o.seller ?? `Magaza ${i}`,
    price:
      o.tl === null
        ? { kurus: null, status: "missing", text: null }
        : { kurus: Math.round(o.tl * 100), status: "listed", text: `₺${o.tl}` },
    referencePriceKurus: null,
    position: i + 1,
    promoTag: null,
    secondHandCondition: null,
    extensions: [],
    nearbyStore: false,
    image: null,
    googlePage: null,
    handle: null,
  }));
  return {
    id,
    provider: LIVE_PROVIDER_SERPAPI,
    providerProductId,
    title: offers[0]?.title ?? "",
    multipleSources: offers.length > 1,
    image: null,
    rating: null,
    reviews: null,
    offers: listed,
  };
}
const one = (title: string, tl: number | null = 1000): LiveProduct => product({ title, tl });

const opts = (queryText: string, over: Partial<LiveFitOptions> = {}): LiveFitOptions => ({
  queryText,
  priceMinTl: null,
  priceMaxTl: null,
  ...over,
});

const titlesOf = (list: { product: LiveProduct }[]): string[] => list.map((x) => x.product.title);

describe("fitLiveProducts: bağlamsal uygunluk (genel yasak yok)", () => {
  it("klavye: switch, mousepad, yapboz ve tuş kapağı ana ürünlerin ALTINA iner, hiçbiri yasaklanmaz", () => {
    const keyboards = [
      one("Logitech G Pro Mekanik Oyuncu Klavyesi", 3500),
      one("Redragon K552 Mekanik Klavye", 1200),
    ];
    const noise = [
      one("Mekanik Klavye Switch Seti 90 Adet Kailh Box Red Switch", 400),
      one("Gateron Yellow Pro Switch 110 Adet Hot-Swap Klavye Switch", 600),
      one("Oyuncu Mousepad XL 90x40 Klavye Altlığı", 250),
      one("Klavye Tasarımlı Yapboz 1000 Parça Puzzle", 180),
      one("1000 Parça Puzzle Yapboz Klavye Temalı", 190),
      one("Klavye Tuş Kapağı Keycap Seti PBT", 300),
    ];
    // sağlayıcı sırası karışık: gürültü önde
    const r = fitLiveProducts(
      [
        noise[0],
        keyboards[0],
        noise[1],
        noise[2],
        keyboards[1],
        noise[3],
        noise[4],
        noise[5],
      ] as LiveProduct[],
      opts("klavye"),
    );
    expect(r.stats).toMatchObject({
      total: 8,
      fit: 2,
      demoted: 6,
      rejected: 0,
      conditionalDropped: 0,
    });
    expect(titlesOf(r.shown.slice(0, 2))).toEqual([keyboards[0]?.title, keyboards[1]?.title]);
    expect(r.shown.slice(0, 2).every((x) => x.fit.verdict === "fit")).toBe(true);
    expect(r.shown.slice(2).every((x) => x.fit.verdict === "demoted")).toBe(true);
    expect(r.shown).toHaveLength(8); // hiçbir ürün gizlenmedi
    // yapboz nedeni tema sözü
    const yapboz = r.shown.find((x) => x.product.title.startsWith("Klavye Tasarımlı Yapboz"));
    expect(yapboz?.fit.reasons).toContain("theme_word");
    const switchSet = r.shown.find((x) => x.product.title.startsWith("Mekanik Klavye Switch Seti"));
    expect(switchSet?.fit.reasons).toContain("rule_demoted");
  });

  it("klavye aksesuarı istenirse (tuş kapağı) aynı ürün ana ürün olur", () => {
    const r = fitLiveProducts(
      [one("Klavye Tuş Kapağı Keycap Seti PBT 104 Tuş", 300)],
      opts("klavye tuş kapağı"),
    );
    expect(r.stats.fit).toBe(1);
  });

  it("kulaklık: kılıf ve yedek ped aşağı iner; 'kulaklık kılıfı' aranırsa kılıf öne çıkar", () => {
    const list = [
      one("Sony WH-1000XM5 için Kulaklık Kılıfı Taşıma Çantası", 300),
      one("Sony WH-1000XM5 Kablosuz Kulaklık", 9000),
      one("WH-1000XM4 İçin Yedek Kulaklık Pedi Ear Pads", 250),
      one("JBL Tune 510BT Bluetooth Kulaklık", 1500),
    ];
    const plain = fitLiveProducts(list, opts("kulaklık"));
    expect(titlesOf(plain.shown.slice(0, 2)).sort()).toEqual(
      ["JBL Tune 510BT Bluetooth Kulaklık", "Sony WH-1000XM5 Kablosuz Kulaklık"].sort(),
    );
    expect(plain.stats).toMatchObject({ fit: 2, demoted: 2, rejected: 0 });

    const wantsCase = fitLiveProducts(list, opts("kulaklık kılıfı"));
    expect(titlesOf(wantsCase.shown.slice(0, 1))).toEqual([
      "Sony WH-1000XM5 için Kulaklık Kılıfı Taşıma Çantası",
    ]);
    expect(wantsCase.stats.fit).toBe(1);
    // aksesuar sorgusunda kulaklığın kendisi istenen sınıfı taşımıyor: ana ürün değil ama yasaklı da değil
    expect(
      wantsCase.shown.find((x) => x.product.title.startsWith("Sony WH-1000XM5 Kablosuz"))?.fit
        .reasons,
    ).toContain("requested_class_missing");

    const wantsPad = fitLiveProducts(list, opts("kulaklık yedek ped"));
    expect(titlesOf(wantsPad.shown.slice(0, 1))).toEqual([
      "WH-1000XM4 İçin Yedek Kulaklık Pedi Ear Pads",
    ]);
  });

  it("iPhone: telefon önde, kılıf/ekran koruyucu/kablo geride", () => {
    const list = [
      one("iPhone 17 Kılıf Şeffaf Silikon", 150),
      one("Apple iPhone 17 256 GB Akıllı Telefon", 70000),
      one("iPhone 17 Ekran Koruyucu Temperli Cam", 100),
      one("Apple iPhone 17 256 GB Cep Telefonu Aksesuarsız Kutu", 65000),
    ];
    const r = fitLiveProducts(list, opts("iphone 17"));
    expect(titlesOf(r.shown.slice(0, 2)).sort()).toEqual(
      [
        "Apple iPhone 17 256 GB Akıllı Telefon",
        "Apple iPhone 17 256 GB Cep Telefonu Aksesuarsız Kutu",
      ].sort(),
    );
    expect(r.stats).toMatchObject({ fit: 2, demoted: 2 });
  });

  it("switch: switch ürünleri korunur, yalnız Switch kılıfı geride", () => {
    const list = [
      one("Nintendo Switch OLED Model Oyun Konsolu", 14000),
      one("TP-Link TL-SG1008D 8 Port Gigabit Switch", 900),
      one("Nintendo Switch Joy-Con Çift Kontrolcü", 3000),
      one("Gateron Yellow Pro Switch 110 Adet Hot-Swap Klavye Switch", 600),
      one("Nintendo Switch Oyun Kılıfı Taşıma Çantası", 250),
    ];
    const r = fitLiveProducts(list, opts("switch"));
    expect(r.stats).toMatchObject({ total: 5, fit: 4, demoted: 1, rejected: 0 });
    expect(titlesOf(r.shown.slice(4))).toEqual(["Nintendo Switch Oyun Kılıfı Taşıma Çantası"]);
  });

  it("açık olumsuzluk ('kılıf hariç') sınıfı eler; diğer aksesuar yine yalnız aşağı iner", () => {
    const r = fitLiveProducts(
      [
        one("Apple iPhone 17 256 GB", 70000),
        one("iPhone 17 Kılıf Silikon", 150),
        one("iPhone 17 Şarj Kablosu", 200),
      ],
      opts("iphone 17 kılıf hariç"),
    );
    expect(r.stats).toMatchObject({ fit: 1, demoted: 1, rejected: 1 });
    expect(r.rejected[0]?.fit.reasons).toContain("rule_excluded");
  });

  it("koşullu kural: havuzda ≥10 ana ürün varsa laptop çantası elenir, daha azsa yalnız aşağı iner", () => {
    const laptops = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        one(`Lenovo IdeaPad Slim ${i + 3} 15 inç Laptop`, 20000 + i),
      );
    const bag = one("Laptop Çantası 15.6 inç Su Geçirmez", 300);
    const many = fitLiveProducts([...laptops(10), bag], opts("laptop"));
    expect(many.stats).toMatchObject({ fit: 10, conditionalDropped: 1 });
    expect(many.rejected.map((x) => x.product.title)).toEqual([bag.title]);
    const few = fitLiveProducts([...laptops(9), bag], opts("laptop"));
    expect(few.stats).toMatchObject({ fit: 9, demoted: 1, conditionalDropped: 0 });
  });
});

describe("bütçe: deterministik ve SERT filtre", () => {
  const budget = opts("5000 tl altı robot süpürge", { priceMaxTl: 5000 });

  it("sınır dahil: 4.999,90 ve 5.000 uygun; 5.000,01 ve üstü elenir", () => {
    const r = fitLiveProducts(
      [
        one("Xiaomi Robot Süpürge S10", 4999.9),
        one("Roborock Robot Süpürge Q7", 5000),
        one("Dreame Robot Süpürge L10", 5000.01),
        one("Roomba Robot Süpürge 981", 9000),
      ],
      budget,
    );
    expect(r.stats).toMatchObject({ fit: 2, rejected: 2, rejectedByBudget: 2 });
    expect(r.rejected.every((x) => x.fit.reasons.includes("over_budget"))).toBe(true);
  });

  it("alt sınır: priceMin altı elenir", () => {
    const r = fitLiveProducts(
      [one("Xiaomi Robot Süpürge S10", 999.99), one("Xiaomi Robot Süpürge S10 Plus", 1000)],
      opts("robot süpürge", { priceMinTl: 1000 }),
    );
    expect(r.stats).toMatchObject({ fit: 1, rejected: 1 });
    expect(r.rejected[0]?.fit.reasons).toContain("under_budget");
  });

  it("bütçe varken fiyatsız teklif uygun SAYILMAZ; bütçe yoksa fiyatsız ürün kalır", () => {
    const unpriced = one("Xiaomi Robot Süpürge S10", null);
    const withBudget = fitLiveProducts([unpriced], budget);
    expect(withBudget.stats).toMatchObject({ fit: 0, rejected: 1 });
    expect(withBudget.rejected[0]?.fit.reasons).toContain("price_unknown_with_budget");
    expect(fitLiveProducts([unpriced], opts("robot süpürge")).stats.fit).toBe(1);
  });

  it("teklif bazlı: bütçeye uyan başka mağaza teklifi ürünü ayakta tutar, yalnız o teklif uygun", () => {
    const p = product(
      { title: "Roborock Robot Süpürge Q7", seller: "Pahalı", tl: 6000 },
      { title: "Roborock Robot Süpürge Q7", seller: "Ucuz", tl: 4500 },
    );
    const fit = assessLiveFit(p, budget);
    expect(fit.verdict).toBe("fit");
    expect(fit.eligibleOfferIds).toEqual([p.offers[1]?.id]);
    expect(fit.offers.map((o) => o.budget)).toEqual(["over", "in"]);
  });

  it("bütçe içinde ama aksesuar olan ürün (yedek fırça) elenmez, ana ürünlerin altında kalır", () => {
    const r = fitLiveProducts(
      [one("Robot Süpürge Yedek Fırça Seti", 300), one("Xiaomi Robot Süpürge S10", 4500)],
      budget,
    );
    expect(titlesOf(r.shown)).toEqual([
      "Xiaomi Robot Süpürge S10",
      "Robot Süpürge Yedek Fırça Seti",
    ]);
    expect(r.stats).toMatchObject({ fit: 1, demoted: 1, rejected: 0 });
  });

  it("aksesuar da bütçe dışıysa elenir: bütçe aksesuar için de bağlayıcı", () => {
    const r = fitLiveProducts([one("Robot Süpürge Yedek Fırça Seti", 9000)], budget);
    expect(r.stats).toMatchObject({ rejected: 1, rejectedByBudget: 1 });
  });

  it("bütçeye uyan ürün yoksa hiçbiri gösterilmez (gerçek veri örneği: robot süpürgeler 11.499 TL ve üstü)", () => {
    const r = fitLiveProducts(
      [one("Xiaomi Robot Süpürge S10", 11499), one("Roborock Robot Süpürge Q7", 14999)],
      budget,
    );
    expect(r.shown).toEqual([]);
    expect(r.stats.rejectedByBudget).toBe(2);
  });
});

describe("teklif bazlı uyum ve sağlamlık", () => {
  it("aynı ürünün bir teklifi aksesuar başlıklı, biri ana başlıklıysa yalnız ana başlıklı teklif uygun", () => {
    const p = product(
      { title: "iPhone 17 Kılıf Şeffaf", tl: 150 },
      { title: "Apple iPhone 17 256 GB Akıllı Telefon", tl: 70000 },
    );
    const fit = assessLiveFit(p, opts("iphone 17"));
    expect(fit.verdict).toBe("fit");
    expect(fit.eligibleOfferIds).toEqual([p.offers[1]?.id]);
  });

  it("deterministik ve girdiyi değiştirmez", () => {
    const list = [one("Klavye Tasarımlı Yapboz", 180), one("Logitech G Pro Mekanik Klavye", 3500)];
    const snapshot = JSON.stringify(list.map((p) => p.title));
    const a = fitLiveProducts(list, opts("klavye"));
    const b = fitLiveProducts(list, opts("klavye"));
    expect(titlesOf(a.shown)).toEqual(titlesOf(b.shown));
    expect(a.stats).toEqual(b.stats);
    expect(JSON.stringify(list.map((p) => p.title))).toBe(snapshot);
  });

  it("boş girdi", () => {
    expect(fitLiveProducts([], opts("klavye"))).toMatchObject({
      shown: [],
      rejected: [],
      stats: { total: 0 },
    });
  });
});

describe("fitLiveProducts: model / nesil / varyant (gerçek E2E 2026-12-22)", () => {
  const recorded = JSON.parse(
    readFileSync(
      new URL("./serpapi/__fixtures__/recorded-model-titles.json", import.meta.url),
      "utf8",
    ),
  ) as { iphone15: string[]; iphone17: string[] };

  it("iPhone 15: ana sonuçta yalnız baz 15; 16 / Pro / Plus / Pro Max alternatif; hiçbiri elenmez", () => {
    const products = recorded.iphone15.map((title, i) => one(title, 20_000 + i * 1000));
    const out = fitLiveProducts(products, opts("iphone 15"));
    expect(out.shown.map((s) => s.product.title)).toEqual([
      "APPLE iPhone 15",
      "Apple iPhone 15 - Pembe / 128GB / Çevre dostu",
    ]);
    expect(out.alternatives).toHaveLength(6);
    expect(out.rejected).toHaveLength(0);
    expect(out.stats).toMatchObject({ total: 8, fit: 2, alternative: 6, rejected: 0 });
    expect(out.alternatives.every((a) => a.fit.reasons.includes("other_model"))).toBe(true);
    // Alternatifin teklifleri de kullanılabilir kalır (kullanıcı isterse gösterilir).
    expect(out.alternatives.every((a) => a.fit.eligibleOfferIds.length > 0)).toBe(true);
  });

  it("iPhone 17 (kayıtlı 27 ürün): 16 ve 18 nesilleri ana sonuçta yok, baz 17 var", () => {
    const products = recorded.iphone17.map((title, i) => one(title, 50_000 + i));
    const out = fitLiveProducts(products, opts("iphone 17"));
    const shownTitles = out.shown.map((s) => s.product.title);
    expect(shownTitles.some((t) => /iphone 1[68]\b/i.test(t))).toBe(false);
    expect(shownTitles.some((t) => /iphone 17 (pro|plus)|iphone 17e/i.test(t))).toBe(false);
    expect(shownTitles.filter((t) => /^apple iphone 17$/i.test(t))).toHaveLength(5);
    expect(out.alternatives.some((a) => /iphone 18 pro max/i.test(a.product.title))).toBe(true);
  });

  it("Pro sorgusu: Pro ana sonuç, Pro Max ve baz alternatif", () => {
    const out = fitLiveProducts(
      [one("Apple iPhone 15 Pro"), one("Apple iPhone 15 Pro Max"), one("Apple iPhone 15")],
      opts("iphone 15 pro"),
    );
    expect(out.shown.map((s) => s.product.title)).toEqual(["Apple iPhone 15 Pro"]);
    expect(out.alternatives.map((a) => a.product.title).sort()).toEqual([
      "Apple iPhone 15",
      "Apple iPhone 15 Pro Max",
    ]);
  });

  it("model söylemeyen sorguda hiçbir ürün alternatif sayılmaz", () => {
    const out = fitLiveProducts(
      [one("Apple iPhone 15"), one("Apple iPhone 16 Pro Max")],
      opts("iphone"),
    );
    expect(out.alternatives).toHaveLength(0);
    expect(out.shown).toHaveLength(2);
  });

  it("karışık ürün: bir teklif eşleşiyorsa ürün ana sonuçtadır ve yalnız eşleşen teklif uygundur", () => {
    const mixed = product(
      { title: "Apple iPhone 15", tl: 25_000 },
      { title: "Apple iPhone 15 Pro", tl: 28_000 },
    );
    const fit = assessLiveFit(mixed, opts("iphone 15"));
    expect(fit.verdict).toBe("fit");
    expect(fit.eligibleOfferIds).toHaveLength(1);
  });

  it("bütçe sert filtre kalır: bütçe dışı alternatif de elenir", () => {
    const out = fitLiveProducts(
      [one("Apple iPhone 16 Pro Max", 90_000)],
      opts("iphone 15", { priceMaxTl: 30_000 }),
    );
    expect(out.alternatives).toHaveLength(0);
    expect(out.rejected).toHaveLength(1);
  });

  it("aksesuar kuralı bozulmaz: 'iphone 15 kılıf' için 15 kılıfı ana, 15 Pro Max kılıfı alternatif", () => {
    const out = fitLiveProducts(
      [one("iPhone 15 Şeffaf Silikon Kılıf", 200), one("iPhone 15 Pro Max Silikon Kılıf", 250)],
      opts("iphone 15 kılıf"),
    );
    expect(out.shown.map((s) => s.product.title)).toEqual(["iPhone 15 Şeffaf Silikon Kılıf"]);
    expect(out.alternatives.map((a) => a.product.title)).toEqual([
      "iPhone 15 Pro Max Silikon Kılıf",
    ]);
  });
});

describe("aksesuar sızıntısı: model numaralı sorguda fiyat aykırılığı (gerçek E2E 2026-12-24)", () => {
  // Gerçek görünüm: "Iphone 15 Plus" ₺529 (Tasarlabana: büyük olasılıkla kılıf), havuz medyanı ≈ ₺50.000.
  const pool = [
    one("APPLE iPhone 15", 25_596),
    one("Apple iPhone 15 - Pembe / 128GB / Çevre dostu", 21_743),
    one("Apple iPhone 15 Plus", 49_990),
    one("Apple iPhone 15 Pro Max", 66_769),
    one("Apple iPhone 16 Pro Max", 73_977),
  ];
  const leak = product({ title: "Iphone 15 Plus", seller: "Tasarlabana", tl: 529 });

  it("cihaz gibi görünen ama havuzun çok altındaki ürün alternatiflerden ve ana sonuçtan aşağı iner", () => {
    const out = fitLiveProducts([...pool, leak], opts("iphone 15"));
    expect(out.alternatives.map((a) => a.product.title)).not.toContain("Iphone 15 Plus");
    const last = out.shown.at(-1);
    expect(last?.product.title).toBe("Iphone 15 Plus");
    expect(last?.fit.verdict).toBe("demoted");
    expect(last?.fit.reasons).toEqual(["price_outlier_low"]);
    // Gerçek ana ürünler önde ve etkilenmez.
    expect(out.shown.slice(0, 2).map((s) => s.fit.verdict)).toEqual(["fit", "fit"]);
    expect(out.alternatives).toHaveLength(3);
    expect(out.stats.demoted).toBe(1);
  });

  it("ELENMEZ: ürün hâlâ görünür (aksesuar da istenebilir), yalnız aşağı iner", () => {
    const out = fitLiveProducts([...pool, leak], opts("iphone 15"));
    expect(out.rejected).toHaveLength(0);
    expect(out.shown.some((s) => s.product.title === "Iphone 15 Plus")).toBe(true);
  });

  it("yenilenmiş cihaz (~%40 ucuz) aykırı sayılmaz", () => {
    const out = fitLiveProducts(
      [...pool, one("Apple iPhone 15 128 GB Yenilenmiş", 18_000)],
      opts("iphone 15"),
    );
    expect(out.stats.demoted).toBe(0);
  });

  it("aksesuar sorgusunda ucuz ürünler zaten istenendir: kural çalışmaz", () => {
    const cases = [
      one("iPhone 15 Şeffaf Silikon Kılıf", 300),
      one("iPhone 15 Deri Kılıf", 450),
      one("iPhone 15 Cüzdan Kılıf", 600),
      one("iPhone 15 Ekran Koruyucu Kılıf Seti", 40),
      one("iPhone 15 Zırh Kılıf", 900),
    ];
    const out = fitLiveProducts(cases, opts("iphone 15 kılıf"));
    expect(out.stats.demoted).toBe(0);
    expect(out.shown).toHaveLength(5);
  });

  it("model numarası olmayan geniş kategoride (kulaklık) uygulanmaz", () => {
    const wide = [
      one("Kablosuz Kulaklık A", 90),
      one("Kablosuz Kulaklık B", 1_500),
      one("Kablosuz Kulaklık C", 4_000),
      one("Kablosuz Kulaklık D", 9_000),
      one("Kablosuz Kulaklık E", 12_000),
    ];
    expect(fitLiveProducts(wide, opts("kablosuz kulaklık")).stats.demoted).toBe(0);
  });

  it("havuz küçükken (4'ten az fiyatlı ürün) medyan güvenilmez: kural çalışmaz", () => {
    const out = fitLiveProducts(
      [one("Apple iPhone 15", 25_596), one("Iphone 15", 529), one("Apple iPhone 15 Plus", 49_990)],
      opts("iphone 15"),
    );
    expect(out.stats.demoted).toBe(0);
  });
});

describe("kesin yanlış tür ile düşük uygunluk ayrılır (karar 0413)", () => {
  // Başlıklar 1 Ocak 2027 canlı sohbet testinden: "Gözlükten başlayalım" ardından arama.
  const sunglasses = [
    one("Langdon Siyah Unisex Güneş Gözlüğü", 3590),
    one("Erkek Güneş Gözlüğü", 10800),
    one(
      "Project Mayhem Sunglasses Fight Club Oliver Peoples 523 Men Red Lens Sunglasses: With Box",
      538,
    ),
  ];
  const cases = [
    one(
      "Tylers and Snowis Merch Glasses Case for Girl Boy Convenient Zipper Sunglasses Storage Box Anti-Pressure Eyewear Container",
      374,
    ),
    one("Güneş Gözlüğü Kılıfı Fermuarlı Sert Taşıma Kutusu", 120),
    one("Gözlük Temizleme Bezi Mikrofiber 10 Adet", 60),
    one("Gözlük Kutusu Katlanabilir", 90),
  ];

  it("gözlük: kılıf, kutu ve temizleme bezi kesin elenir, gerçek gözlükler kalır", () => {
    const r = fitLiveProducts(
      [
        cases[0],
        sunglasses[0],
        cases[1],
        sunglasses[1],
        cases[2],
        cases[3],
        sunglasses[2],
      ] as LiveProduct[],
      opts("güneş gözlüğü"),
    );
    expect(titlesOf(r.shown).sort()).toEqual(sunglasses.map((p) => p.title).sort());
    expect(r.stats).toMatchObject({ fit: 3, demoted: 0, rejected: 4 });
    expect(r.rejected.every((x) => x.fit.reasons.includes("rule_excluded"))).toBe(true);
  });

  it("karakter adı sorguda olsa da aynı genel kural çalışır", () => {
    const r = fitLiveProducts(
      [cases[0], sunglasses[0]] as LiveProduct[],
      opts("Tyler Durden güneş gözlüğü"),
    );
    expect(titlesOf(r.shown)).toEqual([sunglasses[0]?.title]);
  });

  it("kullanıcı aksesuar istiyorsa aksesuar araması bozulmaz: 'gözlük kılıfı' kılıfı gösterir", () => {
    const r = fitLiveProducts(
      [cases[0], cases[1], sunglasses[0]] as LiveProduct[],
      opts("gözlük kılıfı"),
    );
    expect(r.stats.rejected).toBe(0);
    expect(titlesOf(r.shown.slice(0, 2)).sort()).toEqual([cases[0]?.title, cases[1]?.title].sort());
  });

  it("yalnızca yanlış türler geldiyse liste BOŞ kalır (alakasızla doldurulmaz)", () => {
    const r = fitLiveProducts(
      [cases[0], cases[1], cases[2]] as LiveProduct[],
      opts("güneş gözlüğü"),
    );
    expect(r.shown).toHaveLength(0);
    expect(r.alternatives).toHaveLength(0);
    expect(r.stats).toMatchObject({ total: 3, fit: 0, rejected: 3 });
  });

  // Etiketli kayıtta (gate-baseline + labeled-catalog) genel parça/aksesuar sinyali bu GERÇEK ana ürünleri de
  // işaretledi (44 eleme adayının 10'u). Bu yüzden genel sinyal yalnız aşağı indirir, ASLA elemez.
  it.each([
    [
      "kulaklık",
      "Wireless Earphones Hi-Fi Stereo Headphones Noice Cancelling Bluetooth-compatible for Student Girl Women",
    ],
    [
      "parfüm",
      "Lelas Fur 1447 Navy Kadın Erkek Parfüm EDP 100 ml Oryantal Vanilya Kalıcı Ferah Koku",
    ],
    [
      "süpürge",
      "Tefal TY2098WO X-Force Flex 9.60 Kırmızı Dikey Süpürge Şarjlı Kullanım ve Yüksek Kapasite HEPA Filtreli Kablosuz",
    ],
    [
      "süpürge",
      "Roborock H60 Kablosuz Dikey Şarjlı Süpürge 250 Watt Turbo Başlık ve Hepa Filtre Özellikli",
    ],
    [
      "süpürge",
      "Arzum AR4087 Gırgır 2’si1 Arada 550W Dikey Elektrikli Süpürge, El Süpürgesi Özellikli, Yıkanabilir Filtre",
    ],
  ])("geçerli ama belirsiz ürün elenmez (%s): %s", (query, title) => {
    const r = fitLiveProducts([one(title, 3000)], opts(query));
    expect(r.rejected).toHaveLength(0);
    expect(titlesOf(r.shown)).toEqual([title]);
  });
});
