import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { matchLiveOffer, sameSeller, sellerRelation, titleCoverage } from "./live-match.ts";
import type { LiveListedOffer, LiveOffer, LiveOfferSet, LiveProduct } from "./live-types.ts";
import { parseImmersiveResults, parseShoppingResults } from "./serpapi/normalize.ts";

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./serpapi/__fixtures__/${name}`, import.meta.url), "utf8"));

const shopping = parseShoppingResults(fixture("shopping-tr.json"));
const x100 = shopping.products.find(
  (p) => p.providerProductId === "1000000000000000001",
) as LiveProduct;
const listedBase = x100.offers[0] as LiveListedOffer;
const offers = parseImmersiveResults(fixture("immersive-multi-store.json"), x100.id, { wallMs: 1 });

/** Tıklanan liste teklifinin alanlarını değiştirir (ham yanıt değiştirilmez). */
const listed = (patch: Partial<LiveListedOffer> = {}): LiveListedOffer => ({
  ...listedBase,
  ...patch,
});
const priced = (kurus: number | null) => ({
  kurus,
  status: kurus === null ? ("missing" as const) : ("listed" as const),
  text: null,
});

describe("matchLiveOffer", () => {
  it("mağaza ve fiyat eşleşir: exact, doğrudan kanonik adres, diğer satıcılar etiketli ayrı liste", () => {
    const match = matchLiveOffer(listed(), offers);
    expect(match.status).toBe("exact");
    expect(match.resolved?.seller).toBe("Ornek Magaza");
    expect(match.resolved?.url).toBe(
      "https://www.ornekmagaza.example/urun/ornek-marka-x100-siyah-1001?variant=77",
    );
    expect(match.priceDeltaKurus).toBe(0);
    expect(match.listedPriceKurus).toBe(194_900);
    expect(match.currentPriceKurus).toBe(194_900);
    expect(match.alternatives.map((o) => o.seller)).toEqual([
      "Diger Magaza",
      "Pazar Yeri - Pazar Yeri – pazaryeri",
    ]);
    expect(match.alternatives.every((o) => o.seller !== "Ornek Magaza")).toBe(true);
    expect(match.warnings).toEqual([]);
  });

  it("ürün, liste teklifi ve çözümlenen teklif kimlikleri üç ayrı uzaydadır", () => {
    const match = matchLiveOffer(listed(), offers);
    expect(x100.id).toMatch(/^lp_/);
    expect(match.listedOfferId).toBe(listedBase.id);
    expect(match.listedOfferId).toMatch(/^lo_/);
    expect(match.resolved?.id).toMatch(/^lo_/);
    expect(match.resolved?.id).not.toBe(match.listedOfferId);
    expect(match.resolved?.id).not.toBe(x100.id);
    expect(match.resolved?.productId).toBe(x100.id);
  });

  it("aynı ürünün İKİNCİ liste teklifi (farklı satıcı) ayrı eşleşir", () => {
    const second = x100.offers[1] as LiveListedOffer; // "Baska Magaza"
    const match = matchLiveOffer(second, offers);
    expect(match.listedOfferId).toBe(second.id);
    expect(match.listedOfferId).not.toBe(listedBase.id);
    expect(match.status).toBe("store_not_in_offers"); // çözümleme listesinde bu mağaza yok
    expect(match.alternatives).toHaveLength(3);
  });

  it("fiyat farklıysa price_changed: güncel teklif ve fark ayrı döner", () => {
    const match = matchLiveOffer(listed({ price: priced(179_900) }), offers);
    expect(match.status).toBe("price_changed");
    expect(match.listedPriceKurus).toBe(179_900);
    expect(match.currentPriceKurus).toBe(194_900);
    expect(match.priceDeltaKurus).toBe(15_000);
    expect(match.resolved?.url).toMatch(/^https:\/\/www\.ornekmagaza\.example\//);
  });

  it("listede fiyat yoksa karşılaştırma uydurulmaz: price_unknown, fark null", () => {
    const match = matchLiveOffer(listed({ price: priced(null) }), offers);
    expect(match.status).toBe("price_unknown");
    expect(match.priceDeltaKurus).toBeNull();
    expect(match.currentPriceKurus).toBe(194_900);
  });

  it("mağaza satırının fiyatı geçersizse price_unknown + uyarı", () => {
    const set: LiveOfferSet = {
      ...offers,
      offers: offers.offers.map(
        (o, i): LiveOffer =>
          i === 0 ? { ...o, price: { kurus: null, status: "invalid", text: "$12" } } : o,
      ),
    };
    const match = matchLiveOffer(listed(), set);
    expect(match.status).toBe("price_unknown");
    expect(match.warnings).toContain("offer_price_unknown");
  });

  it("listedeki mağaza tekliflerde yoksa bağlantı verilmez; başkasının bağlantısı yerine geçmez", () => {
    const match = matchLiveOffer(listed({ seller: "Olmayan Magaza" }), offers);
    expect(match.status).toBe("store_not_in_offers");
    expect(match.resolved).toBeNull();
    expect(match.currentPriceKurus).toBeNull();
    expect(match.alternatives).toHaveLength(3);
  });

  it("listedeki mağazanın bağlantısı geçersizse (kategori/Google/yok) eşleşme sayılmaz", () => {
    const edge = parseImmersiveResults(fixture("immersive-edge-cases.json"), x100.id, {
      wallMs: 1,
    });
    for (const seller of ["Kategori Magaza", "Google Linkli Magaza", "Linksiz Magaza"]) {
      const match = matchLiveOffer(listed({ seller }), edge);
      expect(match.status, seller).toBe("store_not_in_offers");
      expect(match.resolved, seller).toBeNull();
      expect(match.alternatives.every((o) => o.url !== null)).toBe(true);
    }
  });

  it("teklif yoksa no_offers", () => {
    const match = matchLiveOffer(listed(), { ...offers, offers: [] });
    expect(match.status).toBe("no_offers");
    expect(match.resolved).toBeNull();
    expect(match.alternatives).toEqual([]);
  });

  /** Tek teklifli çözümleme kümesi (ham yanıt değiştirilmez). */
  const offerOf = (seller: string, kurus: number | null, path: string): LiveOffer => ({
    ...(offers.offers[0] as LiveOffer),
    seller,
    price: { kurus, status: kurus === null ? "missing" : "listed", text: null },
    url: `https://www.${path}.example/urun/iphone-17`,
    urlHost: `${path}.example`,
  });
  const setOf = (...list: LiveOffer[]): LiveOfferSet => ({ ...offers, offers: list });

  it("birebir aynı mağaza adı, fiyatı eşit olan farklı adlı mağazaya tercih edilir (Apple / Troy Apple)", () => {
    const set = setOf(
      offerOf("Troy Apple Premium Partner", 8_499_900, "troy"),
      offerOf("Apple", 9_999_900, "apple"),
    );
    const match = matchLiveOffer(listed({ seller: "Apple", price: priced(8_499_900) }), set);
    expect(match.resolved?.seller).toBe("Apple");
    expect(match.sellerMatch).toBe("exact");
    expect(match.status).toBe("price_changed"); // yanlış mağazanın fiyatıyla "exact" sayılmaz
    expect(match.alternatives.map((o) => o.seller)).toEqual(["Troy Apple Premium Partner"]);
  });

  it("YANLIŞ SATICIYA YÖNLENDİRME YOK: yalnız benzer adlı başka mağaza varsa bağlantı verilmez", () => {
    const lookalikes: [string, string][] = [
      ["Apple", "Troy Apple Premium Partner"],
      ["Apple", "Gürgençler Apple Premium Reseller"],
      ["Samsung", "Samsung Yetkili Bayi Teknoloji"],
      ["Teknosa", "Teknosa Servis Merkezi"],
      ["Hepsiburada", "Hepsiburada Tamir"],
      ["n11", "n11 Mağaza Partneri"],
      ["MediaMarkt", "Media Markt Bayi"],
      ["Trendyol", "Trendyol Milla"],
      ["Arçelik", "Arçelik Yetkili Servis"],
    ];
    for (const [listedSeller, other] of lookalikes) {
      // Fiyat da birebir aynı: ad benzerliği + eşit fiyat bile aynı mağaza kanıtı SAYILMAZ.
      const match = matchLiveOffer(
        listed({ seller: listedSeller, price: priced(100_000) }),
        setOf(offerOf(other, 100_000, "baska")),
      );
      expect(match.status, `${listedSeller} / ${other}`).toBe("store_not_in_offers");
      expect(match.resolved, `${listedSeller} / ${other}`).toBeNull();
      expect(match.sellerMatch).toBeNull();
      // Bağlantı yalnız etiketli "diğer satıcı" olarak görünür; listedeki mağazanın yerine geçmez.
      expect(match.alternatives.map((o) => o.seller)).toEqual([other]);
    }
  });

  it("biçim varyantı (Pazaryeri/Türkiye/alan adı) yalnız fiyat BİREBİR aynıysa çözümlenir", () => {
    const set = setOf(offerOf("MediaMarkt Pazaryeri", 96_789_00, "mediamarkt"));
    const same = matchLiveOffer(
      listed({ seller: "MediaMarkt Türkiye", price: priced(96_789_00) }),
      set,
    );
    expect(same.status).toBe("exact");
    expect(same.sellerMatch).toBe("variant");
    // fiyat farklı: aynı mağaza olduğundan emin olunamaz, çözümlenmez ve "diğer satıcı" diye de gösterilmez
    const differs = matchLiveOffer(
      listed({ seller: "MediaMarkt Türkiye", price: priced(90_000_00) }),
      set,
    );
    expect(differs.status).toBe("store_not_in_offers");
    expect(differs.resolved).toBeNull();
    expect(differs.alternatives).toEqual([]);
    // listede fiyat yoksa da çözümlenmez
    const unknown = matchLiveOffer(
      listed({ seller: "MediaMarkt Türkiye", price: priced(null) }),
      set,
    );
    expect(unknown.resolved).toBeNull();
  });

  it("birebir eşleşme varken biçim varyantı yok sayılır", () => {
    const set = setOf(
      offerOf("Amazon.com.tr - Amazon.com.tr – pazaryeri", 5_000_00, "pazar"),
      offerOf("Amazon.com.tr", 6_000_00, "amazon"),
    );
    const match = matchLiveOffer(listed({ seller: "Amazon", price: priced(5_000_00) }), set);
    expect(match.sellerMatch).toBe("exact");
    expect(match.resolved?.seller).toBe("Amazon.com.tr");
    expect(match.status).toBe("price_changed");
  });

  it("pazaryeri/biçim farkı aynı mağaza sayılır", () => {
    const match = matchLiveOffer(listed({ seller: "Pazar Yeri", price: priced(177_900) }), offers);
    expect(match.resolved?.seller).toContain("Pazar Yeri");
    expect(match.status).toBe("exact");
    expect(match.sellerMatch).toBe("variant");
  });

  it("aynı mağazanın iki satırında fiyatı eşit olan seçilir", () => {
    const edge = parseImmersiveResults(fixture("immersive-edge-cases.json"), x100.id, {
      wallMs: 1,
    });
    const siyah = matchLiveOffer(
      listed({
        seller: "Cift Varyant Magaza",
        price: priced(10_700),
        title: "Ornek Marka X100 Kulaklık Siyah",
      }),
      edge,
    );
    expect(siyah.status).toBe("exact");
    expect(siyah.resolved?.url).toBe("https://www.ciftvaryant.example/urun/x100-siyah");
    const beyaz = matchLiveOffer(
      listed({
        seller: "Cift Varyant Magaza",
        price: priced(10_800),
        title: "Ornek Marka X100 Kulaklık Beyaz",
      }),
      edge,
    );
    expect(beyaz.resolved?.url).toBe("https://www.ciftvaryant.example/urun/x100-beyaz");
  });

  it("mağaza başlığı listedekinden farklı ürünse uyarı verir (model/sınıf/varyant)", () => {
    const set = (title: string): LiveOfferSet => ({
      ...offers,
      offers: [{ ...(offers.offers[0] as LiveOffer), title }],
    });
    const phone = listed({ title: "Apple iPhone 17 256 GB Beyaz" });
    expect(matchLiveOffer(phone, set("Apple iPhone 17 Pro Max 512 GB Siyah")).warnings).toEqual(
      expect.arrayContaining(["line_mismatch", "variant_conflict"]),
    );
    expect(matchLiveOffer(phone, set("Samsung Galaxy Buds Kulaklık")).warnings).toContain(
      "title_mismatch",
    );
    expect(
      matchLiveOffer(phone, set("Apple iPhone 17 256 GB Beyaz Akıllı Telefon")).warnings,
    ).toEqual([]);
  });
});

describe("yardımcılar", () => {
  it("sellerRelation: exact yalnız biçim farkıdır, variant yalnız gürültü sözcüğü farkıdır", () => {
    expect(sellerRelation("FLO.com.tr", "FLO")).toBe("exact");
    expect(sellerRelation("Trendyol", "trendyol.com")).toBe("exact");
    expect(sellerRelation("Çiçek Sepeti", "ciceksepeti.com")).toBe("exact");
    expect(sellerRelation("MediaMarkt", "Media Markt")).toBe("exact"); // yalnız boşluk farkı
    expect(sellerRelation("MediaMarkt Türkiye", "MediaMarkt Pazaryeri")).toBe("variant");
    expect(sellerRelation("Amazon.com.tr", "Amazon.com.tr - Amazon.com.tr – pazaryeri")).toBe(
      "variant",
    );
  });
  it("sellerRelation: ek sözcük, içerme ve kısaltma ilişkilendirilmez", () => {
    expect(sellerRelation("Apple", "Troy Apple Premium Partner")).toBeNull();
    expect(sellerRelation("Apple", "Apple Premium Reseller")).toBeNull();
    expect(sellerRelation("Samsung", "Samsung Yetkili Bayi")).toBeNull();
    expect(sellerRelation("Hepsiburada", "Hepsi Burada Mağaza")).toBeNull();
    expect(sellerRelation("Trendyol", "Hepsiburada")).toBeNull();
    expect(sellerRelation(null, "Trendyol")).toBeNull();
    expect(sellerRelation("", "")).toBeNull();
  });
  it("sellerRelation: tek harfli ayırt edici sözcük korunur (farklı mağazalar eşitlenmez)", () => {
    expect(sellerRelation("Mağaza A", "Mağaza B")).toBeNull();
    expect(sellerRelation("Mağaza 1", "Mağaza 2")).toBeNull();
    expect(sellerRelation("Mağaza A", "Mağaza A")).toBe("exact");
    expect(sellerRelation("Mağaza A", "Mağaza A Pazaryeri")).toBe("variant");
    // noktalı hukuki kısaltma ayırt edici sayılmaz
    expect(sellerRelation("Ornek Elektronik A.Ş.", "Ornek Elektronik")).toBe("variant");
    expect(sellerRelation("Ornek Elektronik Ltd. Şti.", "Ornek Elektronik Pazaryeri")).toBe(
      "variant",
    );
  });
  it("sameSeller = ilişki var mı", () => {
    expect(sameSeller("MediaMarkt Türkiye", "MediaMarkt Pazaryeri")).toBe(true);
    expect(sameSeller("FLO.com.tr", "FLO")).toBe(true);
    expect(sameSeller("Apple", "Troy Apple Premium Partner")).toBe(false);
    expect(sameSeller(null, "Trendyol")).toBe(false);
  });
  it("titleCoverage", () => {
    expect(titleCoverage("Ornek Marka X100 Kulaklık", "Ornek Marka X100 Kulaklık Siyah")).toBe(1);
    expect(titleCoverage("Ornek Marka X100", "Tamamen Baska Urun")).toBe(0);
    expect(titleCoverage("", "x")).toBe(0);
  });
});
