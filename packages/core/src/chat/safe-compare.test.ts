import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildSafeComparison,
  type CompareSourceItem,
  isComparisonQuery,
  isSafeCompareEnabled,
  matchesOption,
  parseOptions,
  planSafeComparison,
} from "./safe-compare.ts";

// Kayıtlı (kilitli) fixture havuzları: gerçek katalog başlıkları.
const FIX = JSON.parse(
  readFileSync(new URL("./safe-compare.fixtures.json", import.meta.url), "utf8"),
) as Record<string, { title: string; brand: string | null; price: number | null }[]>;
const poolOf = (id: string): CompareSourceItem[] =>
  (FIX[id] as (typeof FIX)[string]).map((p, i) => ({
    title: p.title,
    brandName: p.brand,
    merchantName: null,
    minPrice: p.price,
    offerCount: null,
    productId: 1000 + i,
  }));
const mk = (
  title: string,
  tl: number | null,
  over: Partial<CompareSourceItem> = {},
  id: number | null = 1,
): CompareSourceItem => ({
  title,
  brandName: null,
  merchantName: null,
  minPrice: tl === null ? null : tl * 100,
  offerCount: null,
  productId: id,
  ...over,
});
const text = (r: ReturnType<typeof buildSafeComparison>) =>
  r.ok ? r.paragraphs.map((p) => p.text).join("\n") : "";

describe("karşılaştırma isteği ve seçenek ayrıştırma", () => {
  it("karşılaştırma isteğini tanır; tekil sorguyu tanımaz", () => {
    expect(isComparisonQuery("macbook air m3 mü m4 mü hangisini almalıyım")).toBe(true);
    expect(isComparisonQuery("stanley quencher 1,18 l ile 0,89 l arasındaki fark nedir")).toBe(
      true,
    );
    expect(isComparisonQuery("iphone 15 128 gb")).toBe(false);
    expect(isComparisonQuery("hangisi daha iyi")).toBe(false);
  });
  it("seçenekleri ayrıştırır ve bağlamı miras alır", () => {
    expect(parseOptions("qcy arcbuds lite mi lecoo ew308 mü hangisini almalıyım")).toEqual([
      "qcy arcbuds lite",
      "lecoo ew308",
    ]);
    expect(parseOptions("macbook air m3 mü m4 mü hangisini almalıyım")).toEqual([
      "macbook air m3",
      "macbook air m4",
    ]);
    expect(parseOptions("stanley quencher 1,18 l ile 0,89 l arasındaki fark nedir")).toEqual([
      "stanley quencher 1,18 l",
      "stanley quencher 0,89 l",
    ]);
    expect(parseOptions("philips mi cosori mi air fryer hangisi daha mantıklı")).toEqual([
      "philips air fryer",
      "cosori air fryer",
    ]);
  });
  it("birim, ondalık ve model kodu karışmaz", () => {
    expect(
      matchesOption(
        "stanley quencher 1,18 l",
        "Stanley Quencher H2.0 Tumbler 40 Oz (1,18 L) Siyah",
      ),
    ).toBe(true);
    expect(
      matchesOption("stanley quencher 1,18 l", "Stanley Quencher H2.O Tumbler 0.89L Mavi"),
    ).toBe(false);
    expect(
      matchesOption("stanley quencher 0,89 l", "Stanley Quencher H2.O Tumbler 0.89L Mavi"),
    ).toBe(true);
    expect(matchesOption("macbook air m3", "Apple MacBook Air M4 16GB")).toBe(false);
    expect(matchesOption("lecoo ew308", "Lecoo EW308 Kablosuz Bluetooth 5.1 TWS")).toBe(true);
  });
});

describe("kayıtlı fixture karşılaştırmaları", () => {
  it("QCY / Lecoo: fiyat farkı sunucuda hesaplanır, iki ürün de gerçek kimlikle eşlenir", () => {
    const r = buildSafeComparison(
      "qcy arcbuds lite mi lecoo ew308 mü hangisini almalıyım",
      poolOf("N01"),
    );
    expect(r.ok).toBe(true);
    const t = text(r);
    expect(t).toContain("1.999 TL");
    expect(t).toContain("2.249 TL");
    expect(t).toContain("250 TL (en yüksek fiyata göre %11)");
    expect(t).toContain(
      "Fiyat önceliğiniz varsa incelenen 8 sonuç içinde en düşük fiyatlı seçenek Qcy arcbuds lite",
    );
    if (r.ok) expect(r.products.map((p) => p.label)).toEqual(["Qcy arcbuds lite", "Lecoo ew308"]);
    expect(t).not.toMatch(/başlıkta geçiyor|en iyi/i);
  });
  it("M3 / M4: her seçenek için en düşük fiyatlı ürün; fark sunucuda hesaplanır", () => {
    const r = buildSafeComparison("macbook air m3 mü m4 mü hangisini almalıyım", poolOf("N02"));
    expect(r.ok).toBe(true);
    const t = text(r);
    expect(t).toContain("68.999 TL");
    expect(t).toContain("93.499 TL");
    expect(t).toContain("24.500 TL (en yüksek fiyata göre %26)");
    expect(t).toContain("fiyatlar her seçeneğin en düşük fiyatlı ürününe aittir");
    // Kullanıcının yazdığı m3/m4 "fark" olarak tekrarlanmaz; başlıktaki diğer değerler gösterilir.
    expect(t).toContain("Macbook air m3: 512GB");
    expect(t).toContain("Macbook air m4: 256GB");
    expect(t).not.toMatch(/: M3|: M4/);
  });
  it("1,18 L ve 0,89 L kapasite ayrımı: doğru ürünler eşlenir", () => {
    const pool = poolOf("N03");
    const r = buildSafeComparison("stanley quencher 1,18 l ile 0,89 l arasındaki fark nedir", pool);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const big = pool[Number(r.products[0]?.ref.slice(1)) - 1] as CompareSourceItem;
    const small = pool[Number(r.products[1]?.ref.slice(1)) - 1] as CompareSourceItem;
    expect(big.title).toMatch(/1,18/);
    expect(small.title).toMatch(/0\.89/);
    // 1,18 L / 0,89 L kullanıcının kendi belirteçleri: fark paragrafı yok, fiyat farkı var.
    expect(text(r)).toContain("1.439 TL (en yüksek fiyata göre %43)");
    expect(text(r)).not.toContain("Başlıklarda farklı görünen");
  });
});

describe("tek harfli belirteç", () => {
  it("Xbox Series S / Nintendo Switch Oled: iki gerçek ürün eşlenir, aksesuarlar elenir", () => {
    const r = buildSafeComparison(
      "xbox series s mi nintendo switch oled mi hangisini almalıyım",
      poolOf("N22"),
    );
    expect(r.ok).toBe(true);
    expect(text(r)).toContain("42.989 TL");
    expect(text(r)).toContain("26.999 TL");
    expect(text(r)).toContain("15.990 TL (en yüksek fiyata göre %37)");
    expect(text(r)).not.toMatch(/dualsense|gamepad/i);
  });
});

describe("güvenlik: eşleşme, kimlik, kanıt", () => {
  const A = (n: number) => mk("Apple iPhone 15 128 GB Siyah", 50000, { brandName: "Apple" }, n);
  it("fiyat farkı ve yüzde deterministik", () => {
    const r = buildSafeComparison("iphone 15 mi iphone 16 mı hangisi", [
      A(1),
      mk("Apple iPhone 16 128 GB Siyah", 60000, { brandName: "Apple" }, 2),
    ]);
    expect(text(r)).toContain("10.000 TL (en yüksek fiyata göre %17)");
  });
  it("aksesuar ve yanlış model seçenek olarak eşleşmez", () => {
    const pool = [
      mk("iPhone 15 Kılıf Şeffaf Silikon", 199, {}, 1),
      mk("Apple iPhone 14 128 GB", 40000, {}, 2),
      mk("Apple iPhone 16 128 GB", 60000, {}, 3),
    ];
    expect(buildSafeComparison("iphone 15 mi iphone 16 mı hangisi", pool)).toEqual({
      ok: false,
      reason: "option_unmatched",
    });
  });
  it("gerçek ürün kimliği yoksa karşılaştırma gösterilmez", () => {
    const pool = [
      mk("Apple iPhone 15 128 GB", 50000, {}, null),
      mk("Apple iPhone 16 128 GB", 60000, {}, null),
    ];
    expect(buildSafeComparison("iphone 15 mi iphone 16 mı hangisi", pool)).toEqual({
      ok: false,
      reason: "option_unmatched",
    });
  });
  it("seçenek birden çok markaya denk geliyorsa (belirsiz kimlik) gösterilmez", () => {
    const pool = [
      mk("Hp Omen 16 Laptop", 80000, { brandName: "HP" }, 1),
      mk("Acme Omen 16 Laptop", 70000, { brandName: "Acme" }, 2),
      mk("Casper Excalibur G870", 60000, { brandName: "Casper" }, 3),
    ];
    expect(buildSafeComparison("omen 16 mı casper excalibur mu hangisi", pool)).toEqual({
      ok: false,
      reason: "ambiguous_brand",
    });
  });
  it("iki seçenek aynı ürüne denk gelirse gösterilmez", () => {
    expect(
      buildSafeComparison("iphone 15 mi iphone 15 pro mu hangisi", [
        mk("Apple iPhone 15 Pro 128 GB", 70000, {}, 1),
      ]),
    ).toEqual({ ok: false, reason: "same_product" });
  });
  it("yetersiz kanıt (fiyat yok, ayırt edici değer yok): gösterilmez", () => {
    const pool = [
      mk("Marka Alfa Tost Makinesi", null, {}, 1),
      mk("Marka Beta Tost Makinesi", null, {}, 2),
    ];
    expect(buildSafeComparison("alfa mı beta mı hangisi", pool)).toEqual({
      ok: false,
      reason: "no_evidence",
    });
  });
  it("satıcı iddiaları ve başlık metni çıktıya girmez; genel 'en iyi' ilanı yok", () => {
    const pool = [
      mk(
        "Samsung Orijinal Garantili %100 Hakiki Galaxy S24 256 GB",
        40000,
        { brandName: "Samsung" },
        1,
      ),
      mk("Samsung Galaxy S23 256 GB", 30000, { brandName: "Samsung" }, 2),
    ];
    const r = buildSafeComparison("galaxy s24 mü s23 mü hangisini almalıyım", pool);
    expect(r.ok).toBe(true);
    expect(text(r)).not.toMatch(/orijinal|garantili|hakiki|%100|en iyi|güvenilir|ideal/i);
  });
  it("her paragraf biçimi geriye uyumlu (text + evidence), kanıt kimlikleri p1..p8", () => {
    const r = buildSafeComparison(
      "qcy arcbuds lite mi lecoo ew308 mü hangisini almalıyım",
      poolOf("N01"),
    );
    expect(r.ok).toBe(true);
    if (r.ok)
      for (const p of r.paragraphs) for (const e of p.evidence) expect(e.item).toMatch(/^p[1-8]$/);
  });
});

describe("planlama (bayrak varsayılan KAPALI)", () => {
  const Q = "qcy arcbuds lite mi lecoo ew308 mü hangisini almalıyım";
  it("görsel notlar yalnız kapsam taşır: fiyat tutarı ve kazanan dili yok", () => {
    const r = buildSafeComparison(Q, poolOf("N01"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.notes.at(-1)).toContain("İncelenen 8 sonuç içinde");
    expect(r.notes.join(" ")).not.toMatch(/ TL|en iyi|öneri/i);
  });
  it("yalnız tam 'on' iken ve karşılaştırma isteğinde plan üretir", () => {
    expect(planSafeComparison(Q, poolOf("N01"), {})).toBeNull();
    expect(planSafeComparison(Q, poolOf("N01"), { CHAT_COMPARE_SAFE: "true" })).toBeNull();
    const env = { CHAT_COMPARE_SAFE: "on" };
    expect(planSafeComparison(Q, poolOf("N01"), env)?.products).toHaveLength(2);
    expect(planSafeComparison("iphone 15 128 gb", poolOf("N01"), env)).toBeNull();
    expect(planSafeComparison(null, poolOf("N01"), env)).toBeNull();
  });
  it("kimliksiz öğe asla eşlenmez", () => {
    const noId = poolOf("N01").map((p) => ({ ...p, productId: undefined }));
    expect(buildSafeComparison(Q, noId)).toEqual({ ok: false, reason: "option_unmatched" });
  });
});

describe("normalizasyon: bitişik / ayrık yazım", () => {
  const AF = [
    mk(
      "Philips Avance Collection HD9650/90 XXL Airfryer 7.3 Lt Tek Hazneli",
      8800,
      { brandName: "Philips" },
      1,
    ),
    mk(
      "Cosori Premium XXL 5.8-Quart Dokunmatik Panelli Yağsız Air Fryer",
      11174,
      { brandName: "Cosori" },
      2,
    ),
    mk("Philips Airfryer Aksesuar Pişirme Kağıdı Seti", 120, { brandName: "Philips" }, 3),
  ];
  it("'air fryer' sorgusu 'Airfryer' başlığıyla ve 'Air Fryer' başlığıyla eşleşir", () => {
    expect(matchesOption("philips air fryer", AF[0]?.title as string)).toBe(true);
    expect(matchesOption("cosori air fryer", AF[1]?.title as string)).toBe(true);
    expect(matchesOption("cosori airfryer", AF[1]?.title as string)).toBe(true);
    const r = buildSafeComparison("philips mi cosori mi air fryer hangisi daha mantıklı", AF);
    expect(r.ok).toBe(true);
    expect(text(r)).toContain("8.800 TL");
    expect(text(r)).toContain("11.174 TL");
  });
  it("birleştirme model/kapasite belirtecini bozmaz (rakamlı belirteçler birleşmez)", () => {
    expect(matchesOption("macbook air m3", "Apple MacBook Air M4 16GB")).toBe(false);
    expect(matchesOption("stanley 1,18 l", "Stanley Quencher 0.89L")).toBe(false);
    expect(matchesOption("air fryer 7.3 l", "Philips Airfryer 7.3 Lt")).toBe(true); // lt = l (tanımlı birim eşdeğerliği)
    expect(matchesOption("air fryer 5.5 l", "Philips Airfryer 7.3 Lt")).toBe(false);
  });
});

describe("fiyat iddiası kapsamı ve varyantlar", () => {
  const pool = [
    mk("Apple MacBook Air M3 16GB 256GB SSD", 70000, { brandName: "Apple" }, 1),
    mk("Apple MacBook Air M3 16GB 512GB SSD", 75000, { brandName: "Apple" }, 2),
    mk("Apple MacBook Air M4 16GB 256GB SSD", 95000, { brandName: "Apple" }, 3),
    mk("Samsung Televizyon 55 inç", 20000, { brandName: "Samsung" }, 4),
  ];
  it("'en düşük fiyat' yalnız incelenen havuzu kapsar ve bu açık yazılır; yüzde temeli açık", () => {
    const r = buildSafeComparison("macbook air m3 mü m4 mü hangisini almalıyım", pool);
    const t = text(r);
    expect(t).toContain("incelenen 4 sonuç içinde en düşük fiyatlı");
    expect(t).toContain("25.000 TL (en yüksek fiyata göre %26)");
    expect(t).not.toMatch(/piyasa|genel olarak en|tüm mağaza/i);
  });
  it("seçenek birden çok varyanta denk geliyorsa sayı ve esas açık yazılır (fark gizlenmez)", () => {
    const t = text(buildSafeComparison("macbook air m3 mü m4 mü hangisini almalıyım", pool));
    expect(t).toContain("Macbook air m3: 2");
    expect(t).toContain("fiyatlar her seçeneğin en düşük fiyatlı ürününe aittir");
  });
});
