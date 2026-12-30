import type { LiveChatCard, LiveLinkResult } from "@arilla/core";
import { describe, expect, it } from "vitest";
import {
  autoHasExact,
  autoHasProducts,
  CHAT_LIVE_COPY,
  formatLiveKurus,
  liveCardPriceLine,
  liveConditionLabel,
  liveLinkNotes,
} from "./chat-live-model.ts";

const base: LiveLinkResult = {
  status: "ok",
  goPath: "/git/x/11111111-1111-4111-8111-111111111111/AAAAAAAAAAAAAAAAAAAAAAAA",
  seller: "Magaza",
  currentPriceKurus: 199_900,
  priceChanged: false,
  priceDeltaKurus: null,
  campaignDiscountKurus: null,
  outOfStock: false,
  warnings: [],
  alternatives: [],
  otherColorCount: 0,
  excludedCount: 0,
  condition: null,
  message: "ok",
};

describe("chat live gösterim modeli", () => {
  it("kuruş tamsayısı TL olarak biçimlenir; bilinmeyen fiyat null", () => {
    expect(formatLiveKurus(194_900)).toMatch(/1\.949/);
    expect(formatLiveKurus(null)).toBeNull();
  });

  it("ek satırlar yalnız dolu alanlar için yazılır", () => {
    expect(liveLinkNotes(base)).toEqual([]);
    const notes = liveLinkNotes({
      ...base,
      priceChanged: true,
      priceDeltaKurus: -10_000,
      campaignDiscountKurus: 20_000,
      outOfStock: true,
      otherColorCount: 2,
      excludedCount: 1,
    });
    expect(notes).toHaveLength(5);
    expect(notes[0]).toMatch(/güncel fiyat/);
    expect(notes[0]).toMatch(/eksik/);
    expect(notes).toContain(CHAT_LIVE_COPY.outOfStock);
  });

  const card: LiveChatCard = {
    ref: "lr_aaaaaaaaaaaaaaaaaaaa",
    source: "live_web",
    title: "Apple iPhone 15",
    sellers: ["Myrefurbished", "Getmobil"],
    offerCount: 7,
    priceKurus: 2_562_600,
    priceSeller: "Myrefurbished",
    condition: "refurbished",
    priceTrust: "listed",
    fit: "fit",
    note: null,
  };

  it("fiyat satırı fiyatı veren mağazayı açıkça söyler; fiyat yoksa mağaza yazılmaz", () => {
    const line = liveCardPriceLine(card);
    expect(line).toMatch(/25\.626/);
    expect(line).toContain("Myrefurbished fiyatı");
    expect(line).toContain(CHAT_LIVE_COPY.priceListed);
    expect(liveCardPriceLine({ ...card, priceKurus: null, priceSeller: null })).toBe(
      CHAT_LIVE_COPY.priceUnknown,
    );
    expect(liveCardPriceLine({ ...card, priceSeller: undefined })).not.toContain("fiyatı ·");
    expect(liveCardPriceLine({ ...card, priceKurus: null, listing: { platform: "Letgo" } })).toBe(
      "",
    );
  });

  it("yenilenmiş / ikinci el etiketi: yeni ya da bilinmeyen durumda etiket uydurulmaz", () => {
    expect(liveConditionLabel("refurbished")).toBe("Yenilenmiş");
    expect(liveConditionLabel("second_hand")).toBe("İkinci el");
    expect(liveConditionLabel(null)).toBeNull();
    expect(liveConditionLabel(undefined)).toBeNull();
  });

  it("çözümlemede durum notu: yenilenmiş teklif için kullanıcıya açık uyarı", () => {
    expect(liveLinkNotes({ ...base, condition: "refurbished" })).toEqual([
      CHAT_LIVE_COPY.conditionNote.refurbished,
    ]);
    expect(liveLinkNotes({ ...base, condition: "second_hand" })[0]).toMatch(/ikinci el/);
  });

  it("arayüz metinlerinde yasak sözcük ve tamamen büyük harf yok (CLAUDE.md dil kuralları)", () => {
    const texts: string[] = [
      ...Object.values(CHAT_LIVE_COPY).filter((v): v is never => typeof v === "string"),
      CHAT_LIVE_COPY.offers(3),
      CHAT_LIVE_COPY.otherColors(2),
      CHAT_LIVE_COPY.excluded(1),
      CHAT_LIVE_COPY.priceChanged("₺1", "₺2 fazla"),
      CHAT_LIVE_COPY.campaign("₺3"),
      CHAT_LIVE_COPY.priceFrom("Magaza"),
      CHAT_LIVE_COPY.conditionLabel.refurbished,
      CHAT_LIVE_COPY.conditionLabel.second_hand,
      CHAT_LIVE_COPY.conditionNote.refurbished,
      CHAT_LIVE_COPY.conditionNote.second_hand,
    ];
    for (const text of texts) {
      expect(text).not.toMatch(/satın al|dupe|ucuz/i);
      expect(/\b\p{Lu}{4,}\b/u.test(text)).toBe(false);
    }
  });
});

// Karar 0357: internette bulunan birebir eşleşme katalogdaki benzerlerin altında kalmaz.
describe("autoHasExact", () => {
  const group = (exactRefs: string[]) => ({
    exactRefs,
    live: { status: "ok", refs: ["a"] },
  });
  it("yalnız benzer sonuç varsa blok altta kalır", () => {
    expect(autoHasExact({ groups: [group([])] })).toBe(false);
  });
  it("ürünlerden biri birebir eşleştiyse blok ızgaranın üstüne alınır", () => {
    expect(autoHasExact({ groups: [group([]), group(["a"])] })).toBe(true);
  });
  it("eşleşme yoksa ürün var ama üste alınmaz", () => {
    expect(autoHasProducts({ groups: [group([])] })).toBe(true);
    expect(autoHasExact({ groups: [] })).toBe(false);
  });
});
