import { describe, expect, it } from "vitest";
import { parseModelTurn } from "./contract.ts";
import {
  exactQueryOf,
  identityTargetsOf,
  identityWords,
  imageIdentityMetaOf,
  orderByQueryWords,
  photoResearch,
  relaxPhotoIntent,
  splitProductNames,
  titleMatchesExact,
} from "./image-identity.ts";

describe("fotoğraf araştırması (karar 0354)", () => {
  const nikeShoe = { exactQuery: "Nike Court Vision", query: "beyaz sneaker" };

  it("yalın fotoğrafta tanınan ürünün kendisi araştırılır (karar 0356)", () => {
    expect(photoResearch(nikeShoe, "")).toMatchObject({
      depth: "light",
      focus: "evidence",
      reference: "Nike Court Vision",
      models: ["Nike Court Vision"],
    });
  });

  it("benzeri istenirse alternatifler araştırılır", () => {
    for (const text of ["bunun benzerleri", "alternatif öner", "buna muadil bir şey"]) {
      expect(photoResearch(nikeShoe, text)).toMatchObject({ depth: "full", focus: "alternatives" });
    }
  });

  it("tanınmayan üründe görünen tür araştırılır, yazılan koşul soruya girer", () => {
    const out = photoResearch({ query: "siyah deri omuz çantası" }, "2000 TL altı");
    expect(out?.focus).toBeUndefined();
    expect(out?.question).toContain("siyah deri omuz çantası");
    expect(out?.question).toContain("2000 TL altı");
  });

  it("ürün metni yoksa araştırma yok", () => {
    expect(photoResearch({}, "bul")).toBeNull();
  });
});

import { emptyIntent, mergeSearchIntent, parseStoredIntent } from "./intent.ts";

const nike = {
  brand: "Nike",
  model: "Air Force 1 '07 LV8",
  visible_text: null,
  confidence: "high",
};

describe("fotograf urun kimligi (karar 0340)", () => {
  it("yuksek guvende marka + model sorgusu uretir", () => {
    expect(exactQueryOf(nike)).toBe("Nike Air Force 1 '07 LV8");
    expect(exactQueryOf({ ...nike, brand: null, model: null, visible_text: "Euro Truck 2" })).toBe(
      "Euro Truck 2",
    );
  });

  it("dusuk guven, tek sozcuk ve kisisel veri reddedilir", () => {
    expect(exactQueryOf({ ...nike, confidence: "medium" })).toBeUndefined();
    expect(exactQueryOf({ ...nike, model: null })).toBeUndefined();
    expect(exactQueryOf({ ...nike, brand: null, model: "Ali 0532 111 22 33" })).toBeUndefined();
    expect(exactQueryOf(null)).toBeUndefined();
  });

  it("guven duzeyi ve 'adlandirildi' bilgisi turda saklanir; marka/model metni saklanmaz (karar 0357)", () => {
    const turn = (identity: unknown) => {
      const parsed = parseModelTurn({
        action: "search",
        message: "Spor ayakkabıya bakıyorum.",
        intent: { reset: true, clear: false, query: "spor ayakkabı", remove: [] },
        image_identity: identity,
      });
      if (!parsed.ok || parsed.turn.action !== "search") throw new Error("parse");
      return parsed.turn;
    };
    expect(turn(nike).imageIdentity).toEqual({ confidence: "high", named: true });
    expect(turn({ ...nike, confidence: "medium" }).imageIdentity).toEqual({
      confidence: "medium",
      named: true,
    });
    expect(
      turn({ ...nike, confidence: "low", model: null, visible_text: null }).imageIdentity,
    ).toEqual({ confidence: "low", named: false });
    expect(turn(null).imageIdentity).toBeUndefined();
    expect(JSON.stringify(turn(nike).imageIdentity)).not.toContain("Nike");
  });

  // Karar 0357: fotografta birden cok urun okunursa ayri adlardir; birlesik set olarak aranmaz.
  it("birden cok urun ayri adlara bolunur; marka ortak ise ikinciye de verilir", () => {
    const raw = {
      brand: "Logitech",
      model: "MX Keys Mini ve MX Anywhere 3",
      visible_text: null,
      confidence: "high",
    };
    expect(identityTargetsOf(raw)).toEqual(["Logitech MX Keys Mini", "Logitech MX Anywhere 3"]);
    expect(exactQueryOf(raw)).toBe("Logitech MX Keys Mini");
    expect(imageIdentityMetaOf(raw)?.targets).toEqual([
      "Logitech MX Keys Mini",
      "Logitech MX Anywhere 3",
    ]);
  });

  it.each([
    ["Sony WH-1000XM5 + Sony WF-1000XM5", 2],
    ["iPhone 15 Pro / iPhone 16 Pro", 2],
    ["Nike Air Max 90, Nike Air Force 1", 2],
    ["MX Keys Mini and MX Anywhere 3 and K380", 2], // üçüncüsü kesilir
  ])("bölünür: %s", (name, count) => {
    const raw = { brand: null, model: name, visible_text: null, confidence: "high" };
    expect(identityTargetsOf(raw)).toHaveLength(count);
  });

  it.each([
    "Çay ve Kahve Seti",
    "Kırmızı Elma ve Armut Suyu",
    "Black & Decker BDCDD12",
    "Dolce & Gabbana Light Blue",
    "iPhone 15, 128 GB",
    "Samsung Galaxy S24 Ultra 256 GB",
    "Philips HD9650/90 Airfryer",
    // Gercek urun seti/paketi: ayri urunler degil, tek urun kimligi.
    "Logitech MX Keys Mini + MX Anywhere 3 Combo",
    "Logitech MX Keys Mini ve MX Anywhere 3 Set",
    "Philips HD9650 ve HD9252 Bundle",
  ])("tek ürün bölünmez: %s", (name) => {
    expect(splitProductNames(name)).toEqual([name]);
    const raw = { brand: null, model: name, visible_text: null, confidence: "high" };
    expect(imageIdentityMetaOf(raw)?.targets).toBeUndefined();
  });

  it("düşük güvende hiçbir hedef üretilmez", () => {
    const raw = {
      brand: "Logitech",
      model: "MX Keys Mini ve MX Anywhere 3",
      visible_text: null,
      confidence: "medium",
    };
    expect(identityTargetsOf(raw)).toEqual([]);
    expect(imageIdentityMetaOf(raw)?.targets).toBeUndefined();
  });

  it("baslik tum sozcukleri tasimali; yil eki aranmaz", () => {
    const query = "Nike Air Force 1 '07 LV8";
    expect(titleMatchesExact("Nike Air Force 1 Lv8 Erkek Sneaker", query)).toBe(true);
    expect(titleMatchesExact("Nike Air Force 1 '07 Unisex", query)).toBe(false);
  });

  it("model ciktisindan niyete girer, sorgu degisince duser", () => {
    const parsed = parseModelTurn({
      action: "search",
      message: "Spor ayakkabıya bakıyorum.",
      intent: { reset: true, clear: false, query: "pembe spor ayakkabı", remove: [] },
      image_identity: nike,
    });
    if (!parsed.ok || parsed.turn.action !== "search") throw new Error("parse");
    const first = mergeSearchIntent(null, parsed.turn.intent);
    expect(first?.exactQuery).toBe("Nike Air Force 1 '07 LV8");
    expect(parseStoredIntent(JSON.parse(JSON.stringify(first)))?.exactQuery).toBe(
      first?.exactQuery,
    );
    const same = mergeSearchIntent(first, {
      reset: false,
      clear: false,
      remove: [],
      priceMax: 500,
    });
    expect(same?.exactQuery).toBe(first?.exactQuery);
    const other = mergeSearchIntent(first, {
      reset: false,
      clear: false,
      remove: [],
      query: "masa lambası",
    });
    expect(other?.exactQuery).toBeUndefined();
    expect(emptyIntent("x").exactQuery).toBeUndefined();
  });

  it("benzer aramasi genel kalir; yazilan marka ve renk filtre kalir", () => {
    const patch = {
      exactQuery: "Nike Air Force 1",
      query: "pembe yeşil nike air force spor ayakkabı",
      brand: "Nike",
      colors: ["pembe", "yeşil"],
    };
    const photo = relaxPhotoIntent(patch, "");
    expect(photo.query).toBe("pembe yeşil spor ayakkabı");
    expect(photo.brand).toBeUndefined();
    expect(photo.colors).toBeUndefined();
    const typed = relaxPhotoIntent(patch, "Nike olsun, yeşil");
    expect(typed.brand).toBe("Nike");
    expect(typed.colors).toEqual(["yeşil"]);
    expect(typed.query).toContain("nike");
    expect(relaxPhotoIntent({ ...patch, query: "nike air force" }, "").query).toBe(
      "nike air force",
    );
    const items = [{ title: "Air Force 1 Siyah" }, { title: "Air Force 1 Pembe" }];
    expect(orderByQueryWords(items, "pembe spor ayakkabı")[0]?.title).toBe("Air Force 1 Pembe");
  });

  // Türkçe harfler sözcüğü BÖLMEZ ve ASCII karşılığıyla eşleşir (karar 0357: "kişilik" -> "ki","ilik" hatası).
  it("identityWords Türkçe harfleri katlar, sözcüğü bölmez", () => {
    expect(identityWords("2 Kişilik Çadır Şeffaf Öğüt")).toEqual([
      "2",
      "kisilik",
      "cadir",
      "seffaf",
      "ogut",
    ]);
    expect(identityWords("Işık İstanbul")).toEqual(["isik", "istanbul"]);
  });

  it("titleMatchesExact aksanlı ve aksansız başlığı aynı sayar", () => {
    expect(titleMatchesExact("Çelik Şişe Termos 500 ml", "Celik Sise Termos")).toBe(true);
    expect(titleMatchesExact("Celik Sise Termos 500 ml", "Çelik Şişe Termos")).toBe(true);
    expect(titleMatchesExact("Çelik Termos", "Çelik Şişe Termos")).toBe(false);
  });
});
