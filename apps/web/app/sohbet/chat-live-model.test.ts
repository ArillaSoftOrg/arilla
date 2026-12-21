import type { LiveLinkResult } from "@arilla/core";
import { describe, expect, it } from "vitest";
import { CHAT_LIVE_COPY, formatLiveKurus, liveLinkNotes } from "./chat-live-model.ts";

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

  it("arayüz metinlerinde yasak sözcük ve tamamen büyük harf yok (CLAUDE.md dil kuralları)", () => {
    const texts: string[] = [
      ...Object.values(CHAT_LIVE_COPY).filter((v): v is never => typeof v === "string"),
      CHAT_LIVE_COPY.offers(3),
      CHAT_LIVE_COPY.otherColors(2),
      CHAT_LIVE_COPY.excluded(1),
      CHAT_LIVE_COPY.priceChanged("₺1", "₺2 fazla"),
      CHAT_LIVE_COPY.campaign("₺3"),
    ];
    for (const text of texts) {
      expect(text).not.toMatch(/satın al|dupe|ucuz/i);
      expect(/\b\p{Lu}{4,}\b/u.test(text)).toBe(false);
    }
  });
});
