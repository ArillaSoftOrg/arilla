import { describe, expect, it } from "vitest";
import { resolveListingTarget, type ShownProduct, shortProductName } from "./listing-reference.ts";

const sony: ShownProduct[] = [
  {
    brandName: "Sony",
    title: "Sony WH-1000XM5 Tamamen Kablosuz Gürültü Engelleme Özellikli Kulaklık",
  },
  { brandName: "Sony", title: "Sony WH-1000XM5 Kablosuz Kulak Üstü Kulaklık" },
  { brandName: "Sony", title: "1PCS New original loudspeaker For Sony WH-1000XM5 Earphone" },
];
const phones: ShownProduct[] = [
  { brandName: "Apple", title: "Apple iPhone 15 128 GB Siyah" },
  { brandName: "Samsung", title: "Samsung Galaxy S24 256GB" },
];

const ask = (message: string, intentText = "", shown: ShownProduct[] = []) =>
  resolveListingTarget({ message, intentTexts: [intentText], shown: async () => shown });
const found = (product: string) => ({ status: "product", product });

describe("resolveListingTarget", () => {
  it.each([
    "bunun ikinci el ilanlarını göster",
    "Bunun ikinci elini bul",
    "onun 2. el ilanları var mı",
    "peki bu kulaklığın ikinci eli",
    "aynısının kullanılmışını göster",
    "ya bunun ikinci eli?",
  ])("takes the product from the conversation: %s", async (message) => {
    expect(await ask(message, "Sony WH-1000XM5 kulaklık", sony)).toEqual(
      found("Sony WH-1000XM5 kulaklık"),
    );
  });

  it("uses the shown product when the search had no model", async () => {
    expect(await ask("bunun ikinci elini göster", "kulaklık", sony)).toEqual(
      found("Sony WH-1000XM5"),
    );
  });

  it("asks when several different products are on screen", async () => {
    expect(await ask("bunun ikinci elini göster", "telefon", phones)).toEqual({
      status: "ambiguous",
      options: ["iPhone 15", "Samsung S24"],
    });
  });

  it("asks when the last search compared two models", async () => {
    expect(await ask("bunun ikinci eli", "iPhone 15 mi Galaxy S24", phones)).toEqual({
      status: "ambiguous",
      options: [],
    });
  });

  it("follows an ordinal to the shown list", async () => {
    expect(await ask("ikincisinin ikinci el ilanları", "telefon", phones)).toEqual(
      found("Samsung S24"),
    );
  });

  it("keeps a colour said with the reference", async () => {
    expect(await ask("bunun siyahının ikinci eli", "iPhone 15", [])).toEqual(
      found("iPhone 15 siyah"),
    );
  });

  it("searches the product the user wrote", async () => {
    expect(await ask("ikinci el iPhone 13 bak", "Sony WH-1000XM5", sony)).toEqual(
      found("iPhone 13"),
    );
    expect(await ask("bu iphone 13 ün ikinci eli", "kulaklık", sony)).toEqual(found("iphone 13"));
  });

  it.each([
    ["bu Samsung'un ikinci eli", "telefon", phones, "Samsung S24"],
    ["şu Apple olanın ikinci eli", "telefon", phones, "iPhone 15"],
    ["bu Fellow Ode değirmenin ikinci eli", "", [], "Fellow Ode değirmen"],
    ["bu Dyson'un ikinci eli", "kulaklık", sony, "Dyson"],
    ["bunun ikinci el deri ceket hali", "", [], "deri ceket"],
  ])(
    "does not ask when the user names the product: %s",
    async (message, intent, shown, product) => {
      expect(await ask(message, intent, shown)).toEqual(found(product));
    },
  );

  it("keeps the previous behaviour without a reference", async () => {
    expect(await ask("ikinci el var mı", "deri ceket", phones)).toEqual(found("deri ceket"));
  });

  it("does not invent a product", async () => {
    expect(await ask("bunun ikinci elini göster")).toEqual({ status: "none" });
    expect(await ask("bunun ikinci elini göster", "bunun", [])).toEqual({ status: "none" });
  });

  it("names a shown product briefly", () => {
    expect(shortProductName(phones[0] as ShownProduct)).toBe("iPhone 15");
  });
});
