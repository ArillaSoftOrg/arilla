import { readFileSync } from "node:fs";
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { liveOfferId, liveProductId, strictSellerKey } from "../live-types.ts";
import { parseImmersiveResults, parseShoppingResults, readPrice } from "./normalize.ts";

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8"));

const shopping = parseShoppingResults(fixture("shopping-tr.json"));
const byProviderId = (id: string) => shopping.products.find((p) => p.providerProductId === id);
const offerOf = (id: string, index = 0) => byProviderId(id)?.offers[index];
const allOffers = shopping.products.flatMap((p) => p.offers);

describe("parseShoppingResults (sentetik fixture)", () => {
  it("satırları ürünlere gruplar; kimliksiz/başlıksız satır ve birebir aynı teklif düşer, sebebi sayılır", () => {
    expect(shopping.stats.received).toBe(14);
    expect(shopping.stats.products).toBe(10);
    expect(shopping.stats.offers).toBe(11);
    expect(shopping.products).toHaveLength(10);
    expect(shopping.stats.dropped).toEqual({
      duplicate_offer: 1,
      missing_title: 1,
      missing_product_id: 1,
    });
  });

  it("aynı ürün kimliğiyle gelen farklı satıcı satırları AYRI teklif olur (düşürülmez)", () => {
    const product = byProviderId("1000000000000000001");
    expect(product?.offers.map((o) => o.seller)).toEqual(["Ornek Magaza", "Baska Magaza"]);
    expect(product?.offers.map((o) => o.price.kurus)).toEqual([194_900, 200_000]);
    expect(new Set(product?.offers.map((o) => o.id)).size).toBe(2);
    expect(product?.offers.map((o) => o.handle?.reveal().page_token)).toEqual([
      "SYNTHTOKEN_0001",
      "SYNTHTOKEN_0008",
    ]);
    // Ürün başlığı ilk satırdan; ikinci satırın kendi başlığı teklifte kalır (uydurma birleştirme yok).
    expect(product?.title).toBe("Ornek Marka X100 Kablosuz Kulaklık Siyah");
    expect(product?.offers[1]?.title).toBe("Ayni Urunun Ikinci Satiri");
  });

  it("alanları aynen eşler; fiyat kuruş tamsayıdır, referans fiyat ayrıdır", () => {
    const p = byProviderId("1000000000000000001");
    const o = offerOf("1000000000000000001");
    expect(p?.title).toBe("Ornek Marka X100 Kablosuz Kulaklık Siyah");
    expect(o?.seller).toBe("Ornek Magaza");
    expect(o?.price).toEqual({ kurus: 194_900, status: "listed", text: "₺1.949,00" });
    expect(o?.referencePriceKurus).toBe(219_900);
    expect(p?.multipleSources).toBe(true);
    expect(p?.rating).toBe(4.4);
    expect(p?.reviews).toBe(120);
    expect(o?.promoTag).toBe("DÜŞÜK FİYAT");
    expect(o?.position).toBe(1);
    expect(o?.image).toEqual({
      url: "https://encrypted-tbn0.gstatic.com/shopping?q=tbn:SYNTHETIC_THUMB_0001",
      source: "provider_thumbnail",
    });
    expect(p?.image).toEqual(o?.image);
    expect(o?.googlePage).toMatch(/^https:\/\/www\.google\.com\.tr\/search\?ibp=oshop/);
  });

  it("kayan nokta hatası yok: 95949.05 TL -> 9594905 kuruş", () => {
    expect(offerOf("1000000000000000002")?.price.kurus).toBe(9_594_905);
    expect(offerOf("1000000000000000007")?.price.kurus).toBe(59_990);
  });

  it("fiyatsız teklif kalır ama fiyat uydurulmaz; yakındaki mağaza etiketi metinden bulunur", () => {
    const o = offerOf("1000000000000000003");
    expect(o?.price).toEqual({ kurus: null, status: "missing", text: null });
    expect(o?.nearbyStore).toBe(true);
    expect(o?.extensions).toEqual(["Yakındaki mağazada, 12 km"]);
    expect(offerOf("1000000000000000001")?.nearbyStore).toBe(false);
  });

  it("yabancı para birimi ve tutarsız fiyat geçersiz sayılır (TL'ye çevrilmez)", () => {
    expect(offerOf("1000000000000000004")?.price).toEqual({
      kurus: null,
      status: "invalid",
      text: "€160",
    });
    expect(offerOf("1000000000000000005")?.price.status).toBe("invalid");
    expect(offerOf("1000000000000000005")?.price.kurus).toBeNull();
  });

  it("ikinci el/yenilenmiş durumu aynen taşır, yeni üründe null", () => {
    expect(offerOf("1000000000000000006")?.secondHandCondition).toBe("yenilenmiş");
    expect(offerOf("1000000000000000001")?.secondHandCondition).toBeNull();
  });

  it("başlıktaki HTML ve adres temizlenir", () => {
    const title = byProviderId("1000000000000000007")?.title ?? "";
    expect(title).not.toMatch(/[<>]|https?:/);
    expect(title).toContain("Ornek");
    expect(title).toContain("Marka Z5");
  });

  it("görsel yalnız beyaz listedeki sağlayıcı adreslerinden gelir", () => {
    expect(offerOf("1000000000000000013")?.image).toBeNull();
    expect(offerOf("1000000000000000012")?.image).toBeNull();
    for (const o of allOffers) {
      if (o.image) {
        expect(o.image.url).toMatch(/^https:\/\/(encrypted-tbn\d\.gstatic\.com|serpapi\.com)\//);
      }
    }
    expect(shopping.stats.withImage).toBe(allOffers.filter((o) => o.image).length);
  });

  it("proxy görseli, gstatic yoksa yedek olarak kabul edilir", () => {
    const parsed = parseShoppingResults({
      shopping_results: [
        {
          title: "Ornek Urun",
          product_id: "1000000000000000050",
          serpapi_thumbnail: "https://serpapi.com/images/url/SYNTHETIC_PROXY_X",
        },
      ],
    });
    expect(parsed.products[0]?.offers[0]?.image).toEqual({
      url: "https://serpapi.com/images/url/SYNTHETIC_PROXY_X",
      source: "provider_proxy",
    });
  });

  it("tutamaç yalnız serpapi.com + beklenen motor + geçerli belirteçten kurulur", () => {
    expect(offerOf("1000000000000000001")?.handle).not.toBeNull();
    expect(offerOf("1000000000000000011")?.handle).toBeNull(); // belirteç yok
    expect(offerOf("1000000000000000012")?.handle).toBeNull(); // başka ana makine
    expect(shopping.stats.withHandle).toBe(allOffers.filter((o) => o.handle).length);
  });

  it("tutamaç yalnız engine+page_token taşır; fazladan parametre ve api_key atılır", () => {
    const handle = offerOf("1000000000000000013")?.handle;
    expect(handle?.reveal()).toEqual({
      engine: "google_immersive_product",
      page_token: "SYNTHTOKEN_0013",
    });
    expect(JSON.stringify(handle?.reveal())).not.toContain("SIZMAMALI");
  });

  it("belirteç asla seri hale gelmez, günlüğe/inspect'e girmez", () => {
    const serialized = JSON.stringify(shopping);
    expect(serialized).not.toContain("SYNTHTOKEN");
    expect(serialized).not.toContain("page_token");
    expect(inspect(shopping.products[0], { depth: 6 })).not.toContain("SYNTHTOKEN");
    expect(String(offerOf("1000000000000000001")?.handle)).toBe("LiveResolveHandle");
  });

  it("categorized_shopping_results okunmaz", () => {
    expect(byProviderId("1000000000000000099")).toBeUndefined();
  });

  it("boş/bozuk girdi atmaz", () => {
    for (const bad of [
      null,
      undefined,
      5,
      "x",
      [],
      {},
      { shopping_results: "x" },
      { shopping_results: [null, 3] },
    ]) {
      expect(parseShoppingResults(bad).products).toEqual([]);
    }
  });
});

describe("kimlikler: harici ürün kimliği ile mağaza teklifi kimliği ayrı", () => {
  it("aynı girdi aynı kimliği üretir; önekler farklıdır", () => {
    const a = liveProductId("serpapi_google_shopping", "1000000000000000001");
    expect(a).toBe(liveProductId("serpapi_google_shopping", "1000000000000000001"));
    expect(a).toMatch(/^lp_[0-9a-f]{20}$/);
    const offer = liveOfferId(a, "ornekmagaza", "x");
    expect(offer).toMatch(/^lo_[0-9a-f]{20}$/);
    expect(offer).not.toBe(a);
  });

  it("aynı mağaza farklı üründe farklı teklif kimliği alır; farklı ayırıcı farklı teklif verir", () => {
    const p1 = liveProductId("serpapi_google_shopping", "1");
    const p2 = liveProductId("serpapi_google_shopping", "2");
    expect(liveOfferId(p1, "magaza")).not.toBe(liveOfferId(p2, "magaza"));
    expect(liveOfferId(p1, "magaza", "a")).not.toBe(liveOfferId(p1, "magaza", "b"));
  });

  it("liste teklif kimlikleri ürün kimlikleriyle çakışmaz ve her teklif için benzersizdir", () => {
    const productIds = new Set(shopping.products.map((p) => p.id));
    const offerIds = new Set(allOffers.map((o) => o.id));
    expect(productIds.size).toBe(shopping.products.length);
    expect(offerIds.size).toBe(allOffers.length);
    for (const id of offerIds) expect(productIds.has(id as never)).toBe(false);
  });

  it("strictSellerKey büyük/küçük harf, aksan ve noktalamayı katlar", () => {
    expect(strictSellerKey("Çiçek Sepeti")).toBe("ciceksepeti");
    expect(strictSellerKey("FLO.com.tr")).toBe("flocomtr");
    expect(strictSellerKey("İnce Hesap")).toBe(strictSellerKey("ince hesap"));
  });
});

describe("readPrice", () => {
  it("TRY işaretli tek tutarı kuruşa çevirir", () => {
    expect(readPrice("₺1.949,00", 1949)).toEqual({
      kurus: 194_900,
      status: "listed",
      text: "₺1.949,00",
    });
    expect(readPrice("₺532,65", 532.65).kurus).toBe(53_265);
    expect(readPrice("1.299,90 TL", undefined).kurus).toBe(129_990);
  });
  it("sayısal alan yoksa yalnız metne güvenir; farkı ≤1 kuruş tolere eder", () => {
    expect(readPrice("₺10,00", undefined).status).toBe("listed");
    expect(readPrice("₺10,00", 10.004).status).toBe("listed");
    expect(readPrice("₺10,00", 10.5).status).toBe("invalid");
  });
  it("eksik, işaretsiz, çok tutarlı ya da metin dışı girdiler uydurulmaz", () => {
    expect(readPrice(undefined, 5).status).toBe("missing");
    expect(readPrice("", 5).status).toBe("missing");
    expect(readPrice("1.949,00", 1949).status).toBe("invalid"); // para birimi işareti yok
    expect(readPrice("₺10 - ₺20", undefined).status).toBe("invalid");
    expect(readPrice({ price: "₺1" }, 1).status).toBe("missing");
  });
});

describe("parseImmersiveResults (sentetik fixture)", () => {
  const productId = liveProductId("serpapi_google_shopping", "1000000000000000001");
  const multi = parseImmersiveResults(fixture("immersive-multi-store.json"), productId, {
    wallMs: 5,
  });

  it("teklifleri tipli döner; teklif kimliği ürün kimliğinden ayrıdır", () => {
    expect(multi.offers.map((o) => o.seller)).toEqual([
      "Ornek Magaza",
      "Diger Magaza",
      "Pazar Yeri - Pazar Yeri – pazaryeri",
    ]);
    for (const offer of multi.offers) {
      expect(offer.id).toMatch(/^lo_/);
      expect(offer.productId).toBe(productId);
      expect(offer.id).not.toBe(productId);
    }
    expect(new Set(multi.offers.map((o) => o.id)).size).toBe(3);
    expect(multi.brand).toBe("Ornek Marka");
    expect(multi.priceRangeText).toBe("₺1.800-₺2.100");
    expect(multi.hasMoreStores).toBe(true);
    expect(multi.variants).toEqual([{ title: "Renk", options: ["Siyah", "Beyaz"] }]);
    expect(multi.meta).toEqual({ wallMs: 5, providerSeconds: 0.95 });
  });

  it("doğrudan mağaza adresi kanonik olur: izleme parametreleri atılır, varyant parametresi kalır", () => {
    const first = multi.offers[0];
    expect(first?.url).toBe(
      "https://www.ornekmagaza.example/urun/ornek-marka-x100-siyah-1001?variant=77",
    );
    expect(first?.url).not.toMatch(/utm_|srsltid/);
    expect(first?.urlHost).toBe("ornekmagaza.example");
    expect(first?.urlRejected).toBeNull();
    expect(first?.price.kurus).toBe(194_900);
    expect(first?.shippingText).toBe("Ücretsiz");
    expect(first?.totalKurus).toBe(194_900);
    expect(first?.details).toEqual(["Online stokta", "14 gün içinde iade"]);
  });

  it("kargo dahil toplamı ayrı tutar, ürün fiyatını değiştirmez", () => {
    const second = multi.offers[1];
    expect(second?.price.kurus).toBe(189_900);
    expect(second?.totalKurus).toBe(194_890);
  });

  const edge = parseImmersiveResults(fixture("immersive-edge-cases.json"), productId, {
    wallMs: 1,
  });
  const edgeBySeller = (name: string) => edge.offers.filter((o) => o.seller === name);

  it("Google, kategori, arama, kök sayfa, http, kimlik bilgili ve eksik adresler reddedilir", () => {
    const rejected = (name: string) => edgeBySeller(name)[0];
    expect(rejected("Google Linkli Magaza")).toMatchObject({
      url: null,
      urlRejected: "unsafe_url",
    });
    expect(rejected("Kategori Magaza")).toMatchObject({
      url: null,
      urlRejected: "not_product_page",
    });
    expect(rejected("Arama Magaza")).toMatchObject({ url: null, urlRejected: "not_product_page" });
    expect(rejected("Kok Magaza")).toMatchObject({ url: null, urlRejected: "not_product_page" });
    expect(rejected("Http Magaza")).toMatchObject({ url: null, urlRejected: "unsafe_url" });
    expect(rejected("Kimlikli Magaza")).toMatchObject({ url: null, urlRejected: "unsafe_url" });
    expect(rejected("Linksiz Magaza")).toMatchObject({ url: null, urlRejected: "missing" });
    for (const offer of edge.offers) {
      if (offer.url !== null) expect(offer.url).toMatch(/^https:\/\//);
      if (offer.url !== null) expect(offer.url).not.toMatch(/google|kategori|arama/);
    }
  });

  it("aynı mağazanın farklı varyantları ayrı teklif kimliği alır; birebir tekrar düşer", () => {
    const rows = edgeBySeller("Cift Varyant Magaza");
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.id)).size).toBe(2);
  });

  it("yabancı para birimli teklif kalır ama fiyatı geçersizdir; adsız satır atlanır", () => {
    expect(edgeBySeller("Dolar Magaza")[0]?.price).toMatchObject({
      kurus: null,
      status: "invalid",
    });
    expect(edge.offers.some((o) => o.title === "Adsiz")).toBe(false);
  });

  it("boş/bozuk girdi atmaz ve teklif uydurmaz", () => {
    for (const bad of [null, {}, { product_results: null }, { product_results: { stores: "x" } }]) {
      expect(parseImmersiveResults(bad, productId, { wallMs: 0 }).offers).toEqual([]);
    }
  });
});
