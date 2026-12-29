import { describe, expect, it } from "vitest";
import { matchLiveOffer } from "./live-match.ts";
import {
  type LiveListedOffer,
  type LiveOffer,
  type LiveOfferSet,
  type LiveProductId,
  type LiveProviderId,
  liveOfferId,
  liveProductId,
} from "./live-types.ts";
import { compareLiveVariant, extractLiveVariant } from "./live-variant.ts";

const v = (title: string, url: string | null = null) => extractLiveVariant(title, url);
const verdict = (ref: string, other: string, url: string | null = null) =>
  compareLiveVariant(v(ref), v(other, url));

describe("extractLiveVariant", () => {
  it("kapasite TB/GB, hacim ml/l ve çok sözcüklü renk (uzay grisi, gri ayrıca sayılmaz)", () => {
    const a = v("Apple iPhone 17 Pro 1 TB Uzay Grisi");
    expect([...a.capacities]).toEqual([1024]);
    expect(a.color).toBe("uzay grisi");
    expect(a.colors).toEqual(["uzay grisi"]);
    expect([...a.line]).toEqual(["pro"]);
    expect([...v("Parfum 100 ml").volumes]).toEqual([100]);
    expect([...v("Parfum 1,5 L").volumes]).toEqual([1500]);
  });

  it("model işareti: 17 ile 17e ayrı, kapasite sayısı model sayılmaz", () => {
    expect([...v("iPhone 17 256 GB").nums]).toEqual(["17"]);
    expect([...v("iPhone 17e 256 GB").nums]).toEqual(["17e"]);
  });

  it("çok renkli başlık: mağaza adresindeki renk= ipucu bunlardan biriyse o seçilir, değilse belirsiz", () => {
    const title = "Zeed Buds Pro Bluetooth Kulaklık Siyah (Zeed Türkiye Garantili) Gri";
    expect(v(title).color).toBeNull();
    expect(v(title).colorAmbiguous).toBe(true);
    expect(v(title, "https://www.n11.com/urun/x-1?renk=gri").color).toBe("gri");
    expect(v(title, "https://www.n11.com/urun/x-1?color=Gri").color).toBe("gri");
    expect(v(title, "https://www.n11.com/urun/x-1?renk=mor").color).toBeNull();
    expect(v(title, "bozuk adres").color).toBeNull();
  });
});

describe("compareLiveVariant", () => {
  it("kapasite farkı eler (gerçek iPhone 17 verisi: 512 GB teklif 256 GB ürünün alternatifi değil)", () => {
    expect(
      verdict("Apple iPhone 17 256 GB Sis Mavisi", "Apple iPhone 17 512 GB Sis Mavisi"),
    ).toEqual({
      verdict: "excluded",
      reason: "capacity",
    });
  });

  it("model serisi eler: 17 / 17e ve Pro / Pro Max", () => {
    expect(verdict("Apple iPhone 17 256 GB", "Apple iPhone 17e 256 GB")).toMatchObject({
      verdict: "excluded",
      reason: "model",
    });
    expect(verdict("Apple iPhone 17 Pro 256 GB", "Apple iPhone 17 Pro Max 256 GB")).toMatchObject({
      verdict: "excluded",
      reason: "model_line",
    });
  });

  it("hacim farkı eler", () => {
    expect(verdict("Marka Edp 50 ml", "Marka Edp 100 ml")).toMatchObject({
      verdict: "excluded",
      reason: "volume",
    });
  });

  it("yalnız renk farkı ELEMEZ, ayırır", () => {
    expect(verdict("Apple iPhone 17 256 GB Beyaz", "Apple iPhone 17 256 GB Siyah")).toEqual({
      verdict: "color_differs",
      unverified: false,
    });
  });

  it("çok renkli başlık referans rengi hiç anmıyorsa başka renk; anıyorsa eşleşir ama doğrulanamaz", () => {
    expect(verdict("iPhone 17 Sis Mavisi", "iPhone 17 Adaçayı Yeşil")).toMatchObject({
      verdict: "color_differs",
    });
    expect(verdict("Buds Pro Siyah", "Buds Pro Siyah Gri")).toEqual({
      verdict: "match",
      unverified: true,
    });
  });

  it("yalnız bir tarafta kapasite varsa eşleşir ama doğrulanamaz olarak işaretlenir", () => {
    expect(verdict("Apple iPhone 17 256 GB", "Apple iPhone 17")).toEqual({
      verdict: "match",
      unverified: true,
    });
  });
});

// --- Eşleştirici: ikinci bir sağlayıcının verisiyle (sağlayıcıdan bağımsızlık sözleşmesi) ---

const SEARCHAPI: LiveProviderId = "searchapi_google_shopping";
const productId: LiveProductId = liveProductId(SEARCHAPI, "pk-1");
const price = (kurus: number | null) => ({
  kurus,
  status: kurus === null ? ("missing" as const) : ("listed" as const),
  text: null,
});

function offer(
  seller: string,
  title: string,
  kurus: number | null,
  extra: Partial<LiveOffer> = {},
) {
  const slug = seller.toLowerCase().replace(/\W+/g, "-");
  const url = `https://www.${slug}.example/urun/${title.toLowerCase().replace(/\W+/g, "-")}-1`;
  return {
    id: liveOfferId(productId, slug, url),
    productId,
    seller,
    title,
    price: price(kurus),
    shippingText: null,
    totalKurus: null,
    rating: null,
    reviews: null,
    details: [],
    url,
    urlHost: `www.${slug}.example`,
    urlRejected: null,
    ...extra,
  } satisfies LiveOffer;
}

const listedOf = (seller: string, title: string, kurus: number): LiveListedOffer => ({
  id: liveOfferId(productId, seller.toLowerCase(), "listed"),
  title,
  seller,
  price: price(kurus),
  referencePriceKurus: null,
  position: 1,
  promoTag: null,
  secondHandCondition: null,
  extensions: [],
  nearbyStore: false,
  image: null,
  googlePage: null,
  handle: null,
});

const setOf = (offers: LiveOffer[]): LiveOfferSet => ({
  productId,
  title: null,
  brand: null,
  priceRangeText: null,
  offers,
  hasMoreStores: false,
  variants: [],
  meta: { wallMs: 1, providerSeconds: null },
});

describe("matchLiveOffer: varyant ayrımı (sağlayıcıdan bağımsız veriyle)", () => {
  it("alternatifler aynı varyant / başka renk / elenen olarak ayrılır", () => {
    const set = setOf([
      offer("Alfa Market", "Apple iPhone 17 256 GB Sis Mavisi", 5_000_00),
      offer("Beta Market", "Apple iPhone 17 256 GB Sis Mavisi", 5_100_00),
      offer("Gama Market", "Apple iPhone 17 256 GB Siyah", 4_900_00),
      offer("Delta Market", "Apple iPhone 17 512 GB Sis Mavisi", 6_000_00),
      offer("Epsilon Market", "Apple iPhone 17e 256 GB Sis Mavisi", 3_000_00),
      offer("Zeta Market", "Apple iPhone 17 Pro 256 GB Sis Mavisi", 7_000_00),
    ]);
    const match = matchLiveOffer(
      listedOf("Alfa Market", "Apple iPhone 17 256 GB Sis Mavisi", 5_000_00),
      set,
    );
    expect(match.status).toBe("exact");
    expect(match.alternatives.map((o) => o.seller)).toEqual(["Beta Market"]);
    expect(match.otherColors.map((o) => o.seller)).toEqual(["Gama Market"]);
    expect(match.excluded.map((e) => [e.offer.seller, e.reason])).toEqual([
      ["Delta Market", "capacity"],
      ["Epsilon Market", "model"],
      ["Zeta Market", "model_line"],
    ]);
    expect(match.warnings).toEqual([]);
  });

  it("aynı mağazanın başka varyantı çözümlenen teklif olmaz: listedeki başlığa uyan satır seçilir", () => {
    const set = setOf([
      offer("Alfa Market", "Apple iPhone 17 512 GB Sis Mavisi", 5_000_00),
      offer("Alfa Market", "Apple iPhone 17 256 GB Sis Mavisi", 5_000_00, {
        id: liveOfferId(productId, "alfa-market", "256"),
        url: "https://www.alfa-market.example/urun/iphone-17-256",
      }),
    ]);
    const match = matchLiveOffer(
      listedOf("Alfa Market", "Apple iPhone 17 256 GB Sis Mavisi", 5_000_00),
      set,
    );
    expect(match.resolved?.title).toBe("Apple iPhone 17 256 GB Sis Mavisi");
    expect(match.warnings).not.toContain("variant_excluded");
  });

  it("aynı mağaza, aynı fiyat, farklı renk: ambiguous_variant ve diğer satıcılar renge göre bölünmez", () => {
    const set = setOf([
      offer("Alfa Market", "Buds Pro Siyah", 3_000_00, {
        url: "https://www.alfa-market.example/urun/buds-siyah-1",
      }),
      offer("Alfa Market", "Buds Pro Gri", 3_000_00, {
        id: liveOfferId(productId, "alfa-market", "gri"),
        url: "https://www.alfa-market.example/urun/buds-gri-1",
      }),
      offer("Beta Market", "Buds Pro Gri", 3_000_00),
    ]);
    const match = matchLiveOffer(listedOf("Alfa Market", "Buds Pro", 3_000_00), set);
    expect(match.warnings).toContain("ambiguous_variant");
    expect(match.otherColors).toEqual([]);
    expect(match.alternatives.map((o) => o.seller)).toEqual(["Beta Market"]);
  });

  it("kampanya: üstü çizili fiyat varsa indirim kuruş olarak döner; stok yok ayrıntısı işaretlenir", () => {
    const set = setOf([
      offer("Alfa Market", "Buds Pro Siyah", 2_999_00, {
        originalPriceKurus: 3_499_00,
        details: ["Stokta yok"],
      }),
    ]);
    const match = matchLiveOffer(listedOf("Alfa Market", "Buds Pro Siyah", 2_999_00), set);
    expect(match.campaignDiscountKurus).toBe(500_00);
    expect(match.resolvedOutOfStock).toBe(true);
    const plain = matchLiveOffer(
      listedOf("Alfa Market", "Buds Pro Siyah", 2_999_00),
      setOf([offer("Alfa Market", "Buds Pro Siyah", 2_999_00)]),
    );
    expect(plain.campaignDiscountKurus).toBeNull();
    expect(plain.resolvedOutOfStock).toBe(false);
  });

  it("çözümlenen satır listedeki ürünle çelişiyorsa variant_excluded uyarısı", () => {
    const set = setOf([offer("Alfa Market", "Apple iPhone 17 512 GB Sis Mavisi", 5_000_00)]);
    const match = matchLiveOffer(
      listedOf("Alfa Market", "Apple iPhone 17 256 GB Sis Mavisi", 5_000_00),
      set,
    );
    expect(match.warnings).toContain("variant_excluded");
  });

  it("ikinci sağlayıcı kimliği tip ve kimlik üretiminde çalışır; kimlikler sağlayıcıya göre ayrışır", () => {
    expect(productId).toMatch(/^lp_/);
    expect(liveProductId("serpapi_google_shopping", "pk-1")).not.toBe(productId);
  });
});
