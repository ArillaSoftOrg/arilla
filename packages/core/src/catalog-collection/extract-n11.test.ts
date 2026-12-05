/** Ornekler 4-5 Aralik 2026'da gorulen n11 sayfalarindan indirgenmistir (yalniz okunan alanlar). */
import { describe, expect, it } from "vitest";
import {
  canonicalN11ProductUrl,
  extractN11Page,
  isN11ListingPath,
  n11Money,
} from "./extract-n11.ts";
import { collectionSourceDef } from "./sources.ts";
import { validateIntakeRecord } from "./validate.ts";

const NOW = "2026-12-04T12:00:00.000Z";
const URL_P =
  "https://www.n11.com/urun/lenovo-ideapad-slim-3-15amn8-82xq00jktx-r5-7520u-8-gb-512-gb-ssd-w11h-156-dizustu-bilgisayar-87245634";
const IMG = "https://n11scdn.akamaized.net/a1/{0}/06/39/70/05/IMG-6213933524893368979.png";

/** Ekrandaki fiyat kutusu: secici -> metin. */
const priceBox = (texts: Record<string, string>) => ({
  querySelectorAll: (selector: string) => {
    const value = texts[selector.replace(".price-wrapper ", "")];
    return value ? [{ textContent: value }] : [];
  },
});
const SEPETTE = { ".price-badge": "SEPETTE", ".oldPrice": "29.999 TL", ins: "24.799 TL" };
const LIST_LD = '{"priceSpecification":{"priceType":"ListPrice","price":"29999.00"}}';

const page = (
  url: string,
  model: unknown,
  shown: Record<string, string> = {},
  jsonLdTexts: string[] = [],
) =>
  extractN11Page({
    url,
    observedAt: NOW,
    scriptTexts: [`window.model = ${JSON.stringify(model)}`],
    jsonLdTexts,
    dom: priceBox(shown),
  });

/** Canli ham veri: sepet indiriminde `oldPrice` ve rozet YOK. */
const product = () => ({
  groupId: 87245634,
  title: "Lenovo Ideapad Slim 3 Dizüstü Bilgisayar",
  priceFloat: 24799,
  oldPrice: null,
  availableToBuy: true,
  secondHand: false,
  productBrand: "Lenovo",
  defaultGtin: "0198154123529",
  defaultSkuId: "127419843501",
  images: [{ path: IMG }],
  seller: { id: 1238603, nickName: "Ahidenal" },
  breadcrumb: [{ name: "Elektronik" }, { name: "Bilgisayar" }],
  productAttributes: [{ key: "Optik Sürücü", value: "Yok" }],
});

const row = (over: Record<string, unknown>) => ({
  title: "Asus VivoBook",
  url: "/urun/asus-vivobook-121629280?magaza=n11",
  displayPrice: 44999,
  oldPrice: "44.999 TL",
  instantDiscountPrice: "43.199,04 TL",
  imagePathList: [IMG],
  sellerId: "5452945",
  skuId: "127451740248",
  ...over,
});

function validate(record: unknown) {
  const def = collectionSourceDef("n11");
  if (!def) throw new Error("n11 yok");
  return validateIntakeRecord(JSON.parse(JSON.stringify(record)), {
    ...def.rules,
    now: new Date(NOW),
    runStart: new Date(NOW),
  });
}

describe("n11 cikaricisi", () => {
  it("adres ve para bicimleri", () => {
    expect(canonicalN11ProductUrl(`${URL_P}?magaza=x`)).toBe(URL_P);
    expect(canonicalN11ProductUrl("https://www.n11.com/bilgisayar")).toBeNull();
    expect(isN11ListingPath("https://www.n11.com/bilgisayar/dizustu-bilgisayar")).not.toBeNull();
    expect(isN11ListingPath("https://www.n11.com/hesabim/siparislerim")).toBeNull();
    expect(n11Money("43.199,04 TL")).toBe(4319904);
    expect(n11Money("ucretsiz")).toBeNull();
  });

  it("sepette fiyati satis fiyati sayilmaz", () => {
    const [item] = page(URL_P, { product: product() }, SEPETTE, [LIST_LD]).items;
    expect(item).toMatchObject({
      externalId: "87245634",
      priceMinor: 2999900,
      listPriceMinor: null,
      basketPriceMinor: 2479900,
      gtin: "0198154123529",
      categoryRaw: "Elektronik > Bilgisayar",
    });
    expect(item?.imageUrl).toContain("/a1/640/");
    expect(validate(item).ok).toBe(true);
  });

  it("ustu cizili deger ekranda dogrulanamazsa kayit alinmaz", () => {
    const result = page(URL_P, { product: product() }, {}, [LIST_LD]);
    expect(result.items).toEqual([]);
    expect(result.dropped.price_unverified).toBe(1);
  });

  it("indirimsiz urunde gorunen fiyat satis fiyatidir", () => {
    const [item] = page(URL_P, { product: product() }).items;
    expect(item).toMatchObject({ priceMinor: 2479900, basketPriceMinor: null });
  });

  it("liste: odemede indirim isaretliyse satis fiyati oldPrice'tir", () => {
    const [item] = page("https://www.n11.com/bilgisayar", {
      searchResults: [
        row({
          displayPrice: 24799,
          oldPrice: "29.999 TL",
          instantDiscountPrice: null,
          mallDiscountAsCheckoutDiscount: true,
        }),
      ],
    }).items;
    expect(item).toMatchObject({ priceMinor: 2999900, basketPriceMinor: 2479900 });
  });

  it("liste karti: kosulsuz fiyat, sepet ayri", () => {
    const result = page("https://www.n11.com/bilgisayar/dizustu-bilgisayar", {
      searchResults: [row({}), row({ url: "/kampanya" })],
    });
    expect(result.dropped.no_content_id).toBe(1);
    expect(result.items[0]).toMatchObject({
      url: "https://www.n11.com/urun/asus-vivobook-121629280",
      priceMinor: 4499900,
      basketPriceMinor: 4319904,
    });
    expect(validate(result.items[0]).ok).toBe(true);
  });

  it("eski gomulu veri ve engel sayfasi kayit uretmez", () => {
    expect(page(URL_P, { product: { ...product(), groupId: 1 } }).items).toEqual([]);
    const blocked = extractN11Page({
      url: URL_P,
      observedAt: NOW,
      scriptTexts: [],
      jsonLdTexts: [],
    });
    expect(blocked.structureFound).toBe(false);
    expect(blocked.kind).toBe("product_page");
  });
});
