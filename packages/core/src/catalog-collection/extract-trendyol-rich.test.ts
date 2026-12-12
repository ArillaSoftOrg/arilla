import { describe, expect, it } from "vitest";
import { extractTrendyolPage } from "./extract-trendyol.ts";
import {
  categoryChain,
  descriptionToText,
  extractTrendyolRich,
  parseTrendyolRich,
  RICH_SOURCE_PATHS,
  richAttributes,
  richVariants,
  trendyolGtin,
} from "./extract-trendyol-rich.ts";

// Karar 0286 olcumunde gozlenen bicimler (sentetik; satici/stok alani YOK).
const jean = {
  id: 1135777591,
  name: "501® LOOSE IN MY BRONCO ERKEK MAVİ JEAN KOT PANTOLON 0057U-0009",
  productCode: "0057U00090",
  productGroupId: 868851696,
  hasHtmlContent: true,
  gender: { id: 2, name: "Erkek" },
  brand: { id: 502, name: "Levi's" },
  webBrand: { id: 289, name: "Levi's", url: "/levi-s-x-b289" },
  category: { id: 1186, name: "Jeans", hierarchy: "Giyim/Alt Giyim/Jeans" },
  categoryTree: [
    { id: 1186, name: "Jeans", parent: 2869 },
    { id: 522, name: "Giyim" },
    { id: 2869, name: "Alt Giyim", parent: 522 },
  ],
  webCategoryTree: JSON.stringify([
    { name: "Jean", id: 120, level: 2 },
    { name: "Giyim", id: 82, level: 1 },
  ]),
  slicingAttributes: { DsmColor: "Indigo" },
  attributes: [
    {
      key: { id: 17, name: "Paça Tipi" },
      value: { id: 120, name: "Boru Paça" },
      type: "Leg Type",
      typeId: 22,
      isStarred: true,
      searchable: true,
      description: "",
      mediaUrls: [],
    },
    {
      key: { id: 893, name: "Kemer/Kuşak Durumu" },
      value: { id: 1178507, name: "Kemersiz" },
      type: "DEFAULT",
      typeId: 0,
      isStarred: false,
      searchable: false,
    },
    { key: { id: 1, name: "Boş" }, value: { id: 2, name: "" } },
  ],
  variants: [
    { itemNumber: 1586978929, value: "32/30", barcode: "5401231703701", price: { value: 1 } },
    { itemNumber: 1586981707, value: "32/32", barcode: "5401231972787" },
    { itemNumber: 1586980000, value: "34/32", barcode: "123456789013" },
  ],
  // Satici/stok alanlari: hicbiri cikarilmamali.
  merchantListing: { merchant: { id: 1, name: "X", taxNumber: "9999999999" } },
};

describe("trendyol rich extraction (decision 0286)", () => {
  it("builds the category chain from parent links and keeps web categories apart", () => {
    const rich = extractTrendyolRich(jean, null);
    expect(rich.categoryIdPath).toEqual([522, 2869, 1186]);
    expect(rich.categoryNamePath).toEqual(["Giyim", "Alt Giyim", "Jeans"]);
    expect(rich.categoryId).toBe(1186);
    expect(rich.webCategoryPath).toEqual([
      { id: 82, name: "Giyim", level: 1 },
      { id: 120, name: "Jean", level: 2 },
    ]);
  });

  it("falls back to array order when parent links are missing and tolerates a JSON string", () => {
    const chain = categoryChain(
      JSON.stringify([
        { id: 1, name: "A" },
        { id: 2, name: "B" },
      ]),
    );
    expect(chain.ids).toEqual([1, 2]);
    expect(categoryChain(null)).toEqual({ ids: [], names: [] });
    expect(categoryChain("not json")).toEqual({ ids: [], names: [] });
  });

  it("keeps ids, brand ids, product code and group id without treating the code as MPN", () => {
    const rich = extractTrendyolRich(jean, null);
    expect(rich).toMatchObject({
      productCode: "0057U00090",
      groupExternalId: "868851696",
      brandId: 502,
      webBrandId: 289,
      webBrandUrl: "/levi-s-x-b289",
      hasHtmlContent: true,
      slicing: { DsmColor: "Indigo" },
    });
    expect(Object.keys(rich)).not.toContain("mpn");
  });

  it("keeps attribute ids and flags, drops empty values", () => {
    const rows = richAttributes(jean.attributes);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      keyId: 17,
      keyName: "Paça Tipi",
      valueId: 120,
      valueName: "Boru Paça",
      typeId: 22,
      type: "Leg Type",
      starred: true,
      searchable: true,
    });
    expect(rows[1]).toMatchObject({ typeId: 0, starred: false, searchable: false });
  });

  it("keeps every variant with its own raw barcode and validates GTIN separately", () => {
    const variants = richVariants(jean.variants);
    expect(variants).toHaveLength(3);
    expect(variants[0]).toEqual({
      itemNumber: "1586978929",
      label: "32/30",
      barcodeRaw: "5401231703701",
      gtin: "5401231703701",
    });
    // Gecersiz kontrol basamagi: ham barkod korunur, GTIN sayilmaz.
    expect(variants[2]).toMatchObject({ barcodeRaw: "123456789013", gtin: null });
    expect(JSON.stringify(variants)).not.toContain("price");
  });

  it("keeps the RAW gender and web gender names, never trusting the id alone (decision 0289)", () => {
    expect(extractTrendyolRich(jean, null)).toMatchObject({
      gender: { id: 2, name: "Erkek" },
      webGender: null,
    });
    // Gozlem: cinsiyetsiz urunde (telefon/laptop) ad BOS, kimlik yine 1.
    expect(extractTrendyolRich({ ...jean, gender: { id: 1, name: "" } }, null).gender).toEqual({
      id: 1,
      name: "",
    });
    // Cocuk urun: gender Kadin kalir, yas grubu webGender'dadir.
    const child = extractTrendyolRich(
      { ...jean, gender: { id: 1, name: "Kadın" }, webGender: { id: 3, name: "Çocuk" } },
      null,
    );
    expect(child.gender).toEqual({ id: 1, name: "Kadın" });
    expect(child.webGender).toEqual({ id: 3, name: "Çocuk" });
    // Alan yok ya da bozuk: null (uydurma yok).
    expect(extractTrendyolRich({ ...jean, gender: undefined }, null).gender).toBeNull();
    expect(extractTrendyolRich({ ...jean, gender: { id: "x", name: 5 } }, null).gender).toBeNull();
    expect(extractTrendyolRich({ ...jean, gender: { name: "Kadın" } }, null).gender).toEqual({
      id: null,
      name: "Kadın",
    });
  });

  it("round-trips gender through the server-side validator and drops oversized names", () => {
    const rich = extractTrendyolRich(
      { ...jean, webGender: { id: 3, name: "Çocuk" } },
      "<p>Yirmi karakterden uzun bir satıcı açıklaması metni.</p>",
    );
    const parsed = parseTrendyolRich(JSON.parse(JSON.stringify(rich)));
    expect(parsed?.gender).toEqual({ id: 2, name: "Erkek" });
    expect(parsed?.webGender).toEqual({ id: 3, name: "Çocuk" });
    // Eski eklenti yuklemesi (alan yok): gecerli, cinsiyet yok.
    const legacy = JSON.parse(JSON.stringify(rich));
    legacy.gender = undefined;
    legacy.webGender = undefined;
    expect(parseTrendyolRich(legacy)).toMatchObject({ gender: null, webGender: null });
    // Uzun ad kirpilir (40), davranisi bozmaz.
    const long = JSON.parse(JSON.stringify(rich));
    long.gender = { id: 1, name: "K".repeat(100) };
    expect(parseTrendyolRich(long)?.gender?.name).toHaveLength(40);
  });

  it("validates GS1 check digits", () => {
    expect(trendyolGtin("195949771569")).toBe("195949771569");
    expect(trendyolGtin("195949771560")).toBeNull();
    expect(trendyolGtin("abc")).toBeNull();
  });

  it("never copies seller, offer or stock fields", () => {
    const json = JSON.stringify(extractTrendyolRich(jean, null));
    expect(json).not.toMatch(/merchant|taxNumber|seller|stock|price/i);
  });

  it("turns seller HTML into plain text and ignores templated or empty descriptions", () => {
    const html =
      '<div><p>​ 30 Derecede yıkanabilir &amp; ütü önerilir.</p><p>Rahat kalıp<br>günlük kullanım için.</p><img src="x"></div>';
    const text = descriptionToText(html);
    expect(text).toBe(
      "30 Derecede yıkanabilir & ütü önerilir.\nRahat kalıp\ngünlük kullanım için.",
    );
    expect(descriptionToText("<p>kısa</p>")).toBeNull();
    expect(descriptionToText(null)).toBeNull();
    expect(descriptionToText('<script>alert("x")</script><p>x</p>')).toBeNull();
  });

  it("documents a source path for every field", () => {
    const rich = extractTrendyolRich(
      jean,
      "<p>Bu bir deneme aciklamasidir, yirmi karakterden uzun.</p>",
    );
    for (const key of Object.keys(RICH_SOURCE_PATHS)) {
      expect(key in rich || key === "description" || key === "categoryIdPath").toBe(true);
    }
    expect(rich.descriptionText).toContain("deneme aciklamasidir");
  });

  it("is attached to product-page items only", () => {
    const shared = `window["__envoy__SHARED_PROPS"]=${JSON.stringify({
      product: {
        ...jean,
        merchantListing: {
          merchant: { id: 7, name: "Magaza" },
          winnerVariant: {
            itemNumber: 1586981707,
            barcode: "5401231972787",
            price: { currency: "TRY", sellingPrice: { value: 1999 } },
          },
          variants: [],
        },
      },
    })};`;
    const page = extractTrendyolPage({
      url: "https://www.trendyol.com/levi-s/501-loose-in-my-bronco-erkek-mavi-jean-kot-pantolon-0057u-0009-p-1135777591",
      observedAt: "2026-12-12T00:00:00.000Z",
      scriptTexts: [shared],
      jsonLdTexts: [],
      descriptionHtml: "<p>Satıcının yazdığı açıklama metni, yirmi karakterden uzundur.</p>",
    });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.rich?.categoryIdPath).toEqual([522, 2869, 1186]);
    expect(page.items[0]?.rich?.descriptionText).toContain("Satıcının yazdığı");
  });
});
