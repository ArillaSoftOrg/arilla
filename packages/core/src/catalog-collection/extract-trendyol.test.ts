import { describe, expect, it } from "vitest";
import {
  canonicalTrendyolProductUrl,
  collectTrendyolPageInputs,
  extractTrendyolPage,
  type TrendyolPageInputs,
  trendyolGtin,
  trendyolInputsFromHtml,
} from "./extract-trendyol.ts";
import iphone from "./fixtures/iphone-857296094.json";
import listing from "./fixtures/listing-cat1.json";
import samba from "./fixtures/samba-813659620.json";
import { validateIntakeRecord } from "./validate.ts";

const input = (fx: {
  url: string;
  observedAt: string;
  scriptTexts: string[];
  jsonLdTexts: string[];
}): TrendyolPageInputs => ({ ...fx });

describe("urun sayfasi (kayitli gercek ornek: iPhone 16 Pro)", () => {
  const page = extractTrendyolPage(input(iphone));
  const item = page.items[0];

  it("istenen alanlar: kimlik, ad, satis fiyati, gorseller, kanonik adres, ana satici, kaynak zamani", () => {
    expect(page.kind).toBe("product_page");
    expect(page.unitKey).toBe("857296094");
    expect(page.structureFound).toBe(true);
    expect(item).toMatchObject({
      externalId: "857296094",
      title: "Apple iPhone 16 Pro 128GB Çöl Titanyum",
      url: "https://www.trendyol.com/apple/iphone-16-pro-128gb-col-titanyum-p-857296094",
      priceMinor: 12_499_900,
      listPriceMinor: 12_799_900,
      basketPriceMinor: null,
      currency: "TRY",
      sellerExternalId: "724838",
      sellerName: "Akarsu İletişim Teknoloji Ürünleri",
      groupExternalId: "653969108",
      // Tek varyant: fiyat ayrimi gerekmez.
      variantExternalId: null,
      variantLabel: null,
      sourcePage: "product_page",
      sourceObservedAt: "2026-10-12T01:19:00Z",
    });
    expect(item?.imageUrls.length).toBeGreaterThan(0);
    expect(item?.imageUrl).toBe(item?.imageUrls[0]);
  });

  it("istenmeyenler yok: stok, diger saticilar, saticinin kisisel/kurumsal bilgisi", () => {
    const json = JSON.stringify(page);
    expect(json).not.toContain("REDACTED");
    expect(json).not.toMatch(/inStock|stock|otherMerchant|taxNumber|address/i);
  });
});

describe("urun sayfasi: sepet indirimi satis fiyatiyla karistirilmaz (Samba, gozlenen alanlar)", () => {
  const item = extractTrendyolPage(input(samba)).items[0];

  it("satis fiyati 7.999; sepette 3.999,50 ayri ve kosullu; JSON-LD fiyati (3.999,50) kullanilmaz", () => {
    expect(item?.priceMinor).toBe(799_900);
    expect(item?.basketPriceMinor).toBe(399_950);
    // Ustu cizili 5.599,30 satis fiyatindan dusuk: liste fiyati sayilmaz.
    expect(item?.listPriceMinor).toBeNull();
  });

  it("cok bedenli: fiyatin ait oldugu ana satici varyanti tasinir", () => {
    expect(item?.variantExternalId).toBe("1084850373");
    expect(item?.variantLabel).toBe("38");
    expect(item?.sellerExternalId).toBe("106871");
  });

  it("barkod ve marka: kazanan varyantin barkodu (karar 0221), diger bedenlerinki degil", () => {
    expect(item?.gtin).toBe("4066765863300");
    expect(item?.brand).toBe("adidas");
  });
});

describe("barkod (karar 0221): yalniz GS1 kontrol basamagi dogruysa", () => {
  it("iPhone (UPC-12) okunur; liste karti barkod tasimaz", () => {
    expect(extractTrendyolPage(input(iphone)).items[0]?.gtin).toBe("195949771569");
    for (const i of extractTrendyolPage(input(listing)).items) expect(i.gtin).toBeNull();
  });

  it("bozuk kontrol basamagi, yanlis uzunluk, harf ve sifirlar reddedilir", () => {
    expect(trendyolGtin("4066765863300")).toBe("4066765863300");
    expect(trendyolGtin(4066765863300)).toBe("4066765863300");
    expect(trendyolGtin("4066765863301")).toBeNull();
    expect(trendyolGtin("40667658633")).toBeNull();
    expect(trendyolGtin("ABC1234567890")).toBeNull();
    expect(trendyolGtin("0000000000000")).toBeNull();
    expect(trendyolGtin(null)).toBeNull();
  });
});

describe("liste sayfasi (kayitli gercek kartlar)", () => {
  const page = extractTrendyolPage(input(listing));

  it("satis fiyati `current`; sepet promosyonu ayri; normal kartta sepet fiyati yok", () => {
    expect(page.kind).toBe("listing_page");
    expect(page.unitKey).toBe("/apple-cep-telefonu-x-b101470-c103498");
    expect(page.rawCount).toBe(2);
    const [basket, plain] = page.items;
    expect(basket).toMatchObject({
      externalId: "1198082362",
      priceMinor: 19_389_900,
      basketPriceMinor: 19_385_900,
      listPriceMinor: 19_780_900,
      sellerName: null,
      sourcePage: "listing_page",
    });
    expect(basket?.url).toBe(
      "https://www.trendyol.com/apple/iphone-18-pro-max-512gb-burgundy-p-1198082362",
    );
    expect(plain).toMatchObject({
      externalId: "762254881",
      priceMinor: 5_899_900,
      basketPriceMinor: null,
      listPriceMinor: null,
      sellerExternalId: "968",
      variantExternalId: null,
    });
  });
});

describe("dogrulanamayan veri uydurulmaz", () => {
  const base = { url: "https://www.trendyol.com/x/y-p-1", observedAt: "2026-10-15T00:00:00Z" };

  it("satis fiyati yoksa kayit uretilmez (JSON-LD fiyati yedek DEGIL)", () => {
    const page = extractTrendyolPage({
      ...base,
      scriptTexts: [
        'window["__envoy__SHARED_PROPS"]={"product":{"id":1,"name":"Y","brand":{"name":"X"},"merchantListing":{"winnerVariant":{"price":{"currency":"TRY","discountedPrice":{"value":10}}}}}}',
      ],
      jsonLdTexts: [
        JSON.stringify({
          "@type": "Product",
          name: "X Y",
          offers: { price: "10", priceCurrency: "TRY" },
        }),
      ],
    });
    expect(page.items).toEqual([]);
    expect(page.dropped).toEqual({ price_unverified: 1 });
  });

  it("gomulu veri adresteki urune ait degilse (sayfa ici gezinme) kayit yok", () => {
    const page = extractTrendyolPage({
      ...input(iphone),
      url: "https://www.trendyol.com/apple/iphone-16-pro-128gb-siyah-titanyum-p-857296083",
    });
    expect(page.items).toEqual([]);
    expect(page.dropped).toEqual({ stale_embedded_data: 1 });
  });

  it("TRY disi para birimi reddedilir; trendyol.com disi sayfa okunmaz; engel sayfasi yapisiz", () => {
    const usd = extractTrendyolPage({
      ...base,
      scriptTexts: [
        'window["__envoy__SHARED_PROPS"]={"product":{"id":1,"name":"Y","merchantListing":{"winnerVariant":{"price":{"currency":"USD","sellingPrice":{"value":10}}}}}}',
      ],
      jsonLdTexts: [],
    });
    expect(usd.dropped).toEqual({ not_try: 1 });
    expect(
      extractTrendyolPage({
        ...base,
        url: "https://evil.example/x/y-p-1",
        scriptTexts: [],
        jsonLdTexts: [],
      }).kind,
    ).toBe("unknown");
    const blocked = extractTrendyolPage({
      ...base,
      scriptTexts: ["<html>challenge</html>"],
      jsonLdTexts: [],
    });
    expect(blocked.structureFound).toBe(false);
    expect(blocked.items).toEqual([]);
  });

  it("kanonik adres: sorgu/parca atilir, baska host ve -p- disi yol reddedilir", () => {
    expect(canonicalTrendyolProductUrl("/a/b-p-12?merchantId=1#x")).toBe(
      "https://www.trendyol.com/a/b-p-12",
    );
    expect(canonicalTrendyolProductUrl("https://m.trendyol.com/a/b-p-12")).toBeNull();
    // /pd/ yonlendirmesi (karar 0247): onek atilir; 4 parcali ya da -p- olmayan yol kabul edilmez.
    expect(canonicalTrendyolProductUrl("https://www.trendyol.com/pd/hp/z2-p-12?boutiqueId=1")).toBe(
      "https://www.trendyol.com/hp/z2-p-12",
    );
    expect(canonicalTrendyolProductUrl("/pd/a/b/c-p-12")).toBeNull();
    expect(canonicalTrendyolProductUrl("/pd/a/b-x-c12")).toBeNull();
    expect(canonicalTrendyolProductUrl("/a/b-x-c12")).toBeNull();
  });
});

describe("girdi toplama: DOM ve kayitli HTML ayni sonucu verir", () => {
  it("icerik betigi yalnizca script metinlerini okur", () => {
    const html = `<script type="application/ld+json">${iphone.jsonLdTexts[0]}</script><script>${iphone.scriptTexts[0]}</script>`;
    const a = extractTrendyolPage(trendyolInputsFromHtml(html, iphone.url, iphone.observedAt));
    const doc = {
      querySelectorAll: () => [
        { type: "application/ld+json", textContent: iphone.jsonLdTexts[0] as string },
        { type: "", textContent: iphone.scriptTexts[0] as string },
      ],
    };
    const b = extractTrendyolPage(collectTrendyolPageInputs(doc, iphone.url, iphone.observedAt));
    expect(a.items).toEqual(b.items);
    expect(a.items).toHaveLength(1);
  });
});

describe("sunucu dogrulamasi (Trendyol kurallari)", () => {
  const rules = {
    urlHost: "trendyol.com",
    imageHost: "dsmcdn.com",
    externalIdPattern: /^[0-9]{1,20}$/,
    canonicalUrl: (url: string, id: string) => new URL(url).pathname.endsWith(`-p-${id}`),
    extended: true,
    now: new Date("2026-10-12T02:00:00Z"),
    runStart: new Date("2026-10-12T00:00:00Z"),
  };

  it("cikarilan kayit sunucuda aynen gecer; ek alanlar korunur", () => {
    const item = extractTrendyolPage(input(samba)).items[0];
    const r = validateIntakeRecord({ ...item, sourceObservedAt: "2026-10-12T01:00:00Z" }, rules);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.record).toMatchObject({
        externalId: "813659620",
        priceMinor: 799_900,
        basketPriceMinor: 399_950,
        variantExternalId: "1084850373",
        sellerName: "SuperStep",
        gtin: "4066765863300",
        brand: "adidas",
        sourcePage: "product_page",
      });
    }
  });

  it("adres kimlikle tutarsizsa, gorsel baska hostta ya da sepet fiyati satis fiyatindan buyukse reddedilir/atilir", () => {
    const item = extractTrendyolPage(input(iphone)).items[0];
    const at = { sourceObservedAt: "2026-10-12T01:00:00Z" };
    expect(validateIntakeRecord({ ...item, ...at, externalId: "1" }, rules)).toEqual({
      ok: false,
      code: "url",
    });
    expect(
      validateIntakeRecord({ ...item, ...at, imageUrls: ["https://evil.example/a.jpg"] }, rules),
    ).toEqual({ ok: false, code: "image_urls" });
    const r = validateIntakeRecord({ ...item, ...at, basketPriceMinor: 99_999_999 }, rules);
    expect(r.ok && r.record.basketPriceMinor).toBeNull();
  });
});

describe("kategori yolu ve ozellikler (karar 0232)", () => {
  const rules = {
    urlHost: "trendyol.com",
    imageHost: "dsmcdn.com",
    externalIdPattern: /^[0-9]{1,20}$/,
    canonicalUrl: (url: string, id: string) => new URL(url).pathname.endsWith(`-p-${id}`),
    extended: true,
    now: new Date("2026-10-12T02:00:00Z"),
    runStart: new Date("2026-10-12T00:00:00Z"),
  };

  /** Kayitli gercek iPhone sayfasina `webCategoryTree` ve `attributes` eklenir (sayfada bulunur). */
  const withProduct = (patch: Record<string, unknown>): TrendyolPageInputs => {
    const key = 'window["__envoy__SHARED_PROPS"]=';
    const scriptTexts = iphone.scriptTexts.map((t) => {
      const i = t.indexOf(key);
      if (i < 0) return t;
      const props = JSON.parse(
        t
          .slice(i + key.length)
          .trim()
          .replace(/;\s*$/, ""),
      );
      Object.assign(props.product, patch);
      return `${t.slice(0, i)}${key}${JSON.stringify(props)}`;
    });
    return { ...input(iphone), scriptTexts };
  };

  it("gezinti yolu (webCategoryTree) en ustten sirali yazilir", () => {
    const page = extractTrendyolPage(
      withProduct({
        webCategoryTree: [
          { name: "Cep Telefonu", id: 103498, level: 3 },
          { name: "Elektronik", id: 104024, level: 1 },
          { name: "Telefon", id: 103497, level: 2 },
        ],
      }),
    );
    expect(page.items[0]?.categoryRaw).toBe("Elektronik > Telefon > Cep Telefonu");
  });

  it("gezinti yolu yoksa category.hierarchy, o da yoksa son ad kullanilir", () => {
    const fallback = extractTrendyolPage(input(iphone)).items[0];
    expect(fallback?.categoryRaw).toContain(" > ");
    expect(fallback?.categoryRaw?.startsWith("Elektronik > Telefon")).toBe(true);
    const leaf = extractTrendyolPage(
      withProduct({ category: { id: 1, name: "Sadece Ad" }, webCategoryTree: undefined }),
    ).items[0];
    expect(leaf?.categoryRaw).toBe("Sadece Ad");
  });

  it("ozellik tablosu anahtar-deger olarak okunur; bos, tekrar ve fazlasi atilir", () => {
    const rows = [
      { key: { name: "Işlemci Modeli" }, value: { name: "12900H" } },
      { key: { name: "Ram (Sistem Belleği)" }, value: { name: "1 GB" } },
      { key: { name: "Işlemci Modeli" }, value: { name: "baska" } },
      { key: { name: "Bos" }, value: { name: "  " } },
      { key: { name: "" }, value: { name: "x" } },
      { key: { name: "Renk" }, value: {} },
    ];
    const item = extractTrendyolPage(withProduct({ attributes: rows })).items[0];
    expect(item?.attributes).toEqual({
      "Işlemci Modeli": "12900H",
      "Ram (Sistem Belleği)": "1 GB",
    });
    const many = Array.from({ length: 60 }, (_, i) => ({
      key: { name: `k${i}` },
      value: { name: `v${i}` },
    }));
    const capped = extractTrendyolPage(withProduct({ attributes: many })).items[0];
    expect(Object.keys(capped?.attributes ?? {}).length).toBe(40);
  });

  it("ozellik yoksa null; liste kartinda ozellik yok", () => {
    expect(extractTrendyolPage(input(iphone)).items[0]?.attributes).toBeNull();
    const card = extractTrendyolPage(input(listing)).items[0];
    expect(card?.attributes).toBeNull();
  });

  it("kayit dogrulayicisi ozellikleri kabul eder, bicimsizi reddeder", () => {
    const item = extractTrendyolPage(
      withProduct({ attributes: [{ key: { name: "Renk" }, value: { name: "Siyah" } }] }),
    ).items[0];
    const at = { sourceObservedAt: "2026-10-12T01:00:00Z" };
    const ok = validateIntakeRecord({ ...item, ...at }, rules);
    expect(ok.ok && ok.record.attributes).toEqual({ Renk: "Siyah" });
    const bad = (attributes: unknown) =>
      validateIntakeRecord({ ...item, ...at, attributes }, rules);
    expect(bad(["Renk", "Siyah"])).toEqual({ ok: false, code: "attributes" });
    expect(bad({ Renk: 5 })).toEqual({ ok: false, code: "attributes" });
    expect(bad({ Renk: "x".repeat(201) })).toEqual({ ok: false, code: "attributes" });
    expect(bad(Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`k${i}`, "v"])))).toEqual({
      ok: false,
      code: "attributes",
    });
    const empty = bad({});
    expect(empty.ok && empty.record.attributes).toBeNull();
  });
});

describe("liste karti: sanitizedPrice bicimi", () => {
  const card = (contentId: number, sanitizedPrice: unknown) => ({
    contentId,
    title: { name: "Kablosuz Klavye", brand: "gameagle" },
    media: { image: "https://cdn.dsmcdn.com/a.jpg", images: [] },
    variants: { isOneSize: true },
    url: `/gameagle/kablosuz-klavye-p-${contentId}`,
    price: { sanitizedPrice },
  });
  const tl = (value: number) => ({ value });
  const extract = (products: unknown[]) =>
    extractTrendyolPage({
      url: "https://www.trendyol.com/klavye-x-c103671",
      observedAt: "2026-12-30T00:00:00Z",
      scriptTexts: [
        `window["__single-search-result__PROPS"]=${JSON.stringify({ data: { products } })}`,
      ],
      jsonLdTexts: [],
    });

  it("sepet promosyonunda satis fiyati ustu cizili, sepet fiyati `finalPrice`", () => {
    const [item] = extract([
      card(1, {
        type: "basket_promotion",
        finalPrice: tl(2329),
        strikeThroughPrice: tl(2587.78),
        currency: "TL",
      }),
    ]).items;
    expect(item).toMatchObject({
      title: "gameagle Kablosuz Klavye",
      priceMinor: 258_778,
      listPriceMinor: null,
      basketPriceMinor: 232_900,
      variantExternalId: null,
    });
    expect(item?.imageUrl).not.toBeNull();
  });

  it("normal ve en dusuk fiyat kartinda satis fiyati `finalPrice`", () => {
    const { items } = extract([
      card(2, { type: "default", finalPrice: tl(849), currency: "TL" }),
      card(3, {
        type: "lowest_price",
        finalPrice: tl(1489),
        strikeThroughPrice: tl(4000),
        currency: "TL",
      }),
    ]);
    expect(items.map((i) => [i.priceMinor, i.listPriceMinor, i.basketPriceMinor])).toEqual([
      [84_900, null, null],
      [148_900, 400_000, null],
    ]);
  });

  it("taninmayan tur ve ustu cizilisiz sepet promosyonu okunmaz", () => {
    const page = extract([
      card(4, { type: "something_new", finalPrice: tl(100), currency: "TL" }),
      card(5, { type: "basket_promotion", finalPrice: tl(100), currency: "TL" }),
    ]);
    expect(page.items).toHaveLength(0);
    expect(page.dropped).toEqual({ price_unverified: 2 });
  });
});
