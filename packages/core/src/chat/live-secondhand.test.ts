import { describe, expect, it, vi } from "vitest";
import {
  asksSecondHand,
  cleanListingTitle,
  isSecondHandEnabledFor,
  listingCategory,
  listingMatches,
  listingThumbnail,
  platformsFor,
  secondHandProduct,
  titlePriceKurus,
  toListings,
} from "../web-search/secondhand.ts";
import { parseChatLivePayload, resolveLiveChatLink } from "./live-chat.ts";
import { planSecondHandTurn } from "./live-secondhand.ts";
import { memoryLiveStore } from "./live-test-store.ts";

const rows = vi.hoisted(() => vi.fn());
vi.mock("../web-search/live-service.ts", async (original) => ({
  ...(await original<typeof import("../web-search/live-service.ts")>()),
  searchListingRows: rows,
}));

const ENV = {
  CHAT_LIVE_SEARCH: "on",
  CHAT_LIVE_OUTBOUND: "on",
  CHAT_LIVE_USERS: "*",
  CHAT_SECONDHAND: "on",
  CHAT_SECONDHAND_USERS: "1",
  LIVE_SHOPPING_ENABLED: "true",
  LIVE_SHOPPING_LEGAL_APPROVED: "true",
  SERPAPI_API_KEY: "test_key_0123456789abcdef",
};
const CONVERSATION = "11111111-2222-4333-8444-555555555555";
const turn = (content: string, userId = 1) => ({
  userId,
  conversationId: CONVERSATION,
  intent: null,
  messages: [{ role: "user" as const, content }],
});

describe("second hand: pure rules", () => {
  it("is closed by default and opens to the listed accounts or to everyone", () => {
    expect(isSecondHandEnabledFor(1, {})).toBe(false);
    expect(isSecondHandEnabledFor(1, { CHAT_SECONDHAND: "on", CHAT_SECONDHAND_USERS: "*" })).toBe(
      true,
    );
    expect(isSecondHandEnabledFor(1, { CHAT_SECONDHAND_USERS: "*" })).toBe(false);
    expect(isSecondHandEnabledFor(2, ENV)).toBe(false);
    expect(isSecondHandEnabledFor(1, ENV)).toBe(true);
  });

  it("detects the request and keeps the product words", () => {
    for (const text of ["ikinci el iphone 15", "2. el üçlü koltuk arıyorum", "Kullanılmış PS5"]) {
      expect(asksSecondHand(text)).toBe(true);
    }
    for (const text of ["iphone 15", "ikinci el olmasın", "ikinci el telefon alınır mı"]) {
      expect(asksSecondHand(text)).toBe(false);
    }
    expect(secondHandProduct("ikinci el iPhone 15 ilanlarını göster")).toBe("iPhone 15");
    expect(secondHandProduct("2. el üçlü koltuk arıyorum")).toBe("üçlü koltuk");
  });

  it("chooses platforms by category", () => {
    expect(platformsFor(listingCategory("iPhone 15"))).toEqual(["sahibinden", "letgo"]);
    expect(platformsFor(listingCategory("üçlü koltuk"))).toEqual(["sahibinden", "letgo"]);
    expect(platformsFor(listingCategory("Zara kadın mont"))).toEqual([
      "sahibinden",
      "dolap",
      "letgo",
    ]);
  });

  it("shows a price only when the listing title states exactly one", () => {
    expect(titlePriceKurus("Nike Air Force 1 - İkinci El 1.499 TL")).toBe(149_900);
    expect(titlePriceKurus("Zara Taşlı Kolye - İkinci El 211,65 TL")).toBe(21_165);
    for (const title of ["iPhone 15 128 GB", "eski 500 TL yeni 400 TL", "Koltuk aylık 900 TL"]) {
      expect(titlePriceKurus(title)).toBeNull();
    }
  });

  it("cleans titles and drops unrelated or accessory listings", () => {
    expect(cleanListingTitle("iPhone 15 128 GB - Sıfırından Uygun Fiyata Al")).toBe(
      "iPhone 15 128 GB",
    );
    expect(cleanListingTitle("Üçlü koltuk 0532 111 22 33 sahibinden.comda - 1358671102")).toBe(
      "Üçlü koltuk",
    );
    expect(listingMatches("iPhone 15 128 GB", "APPLE İPHONE 15 128GB MAVİ")).toBe(true);
    expect(listingMatches("iPhone 15", "iPhone 14 Pro")).toBe(false);
    expect(listingMatches("iPhone 15", "iPhone 15 kılıfı")).toBe(false);
    expect(listingMatches("Zara kadın mont", "Zara şişme mont")).toBe(true);
    expect(listingMatches("iPhone 15", "iPhone 15 Pro Max 512 GB")).toBe(false);
    expect(listingMatches("iPhone 15 Pro", "iPhone 15 Pro 128 GB")).toBe(true);
    expect(cleanListingTitle("iPhone 15 128 GB Beyaz Fiyatı")).toBe("iPhone 15 128 GB Beyaz");
    expect(cleanListingTitle("2 adet koltuk - letgo'dan Sıfırından Uygun")).toBe("2 adet koltuk");
  });

  it("accepts only search engine thumbnails as images", () => {
    for (const url of [
      "https://encrypted-tbn0.gstatic.com/images?q=tbn:abc",
      "https://serpapi.com/searches/abc/images/def.jpeg",
    ]) {
      expect(listingThumbnail(url)).not.toBeNull();
    }
    for (const url of [
      "https://i0.shbdn.com/photos/x.jpg",
      "https://serpapi.com/account.json",
      "http://encrypted-tbn0.gstatic.com/images?q=1",
      "https://gstatic.com.example.org/x.jpg",
    ]) {
      expect(listingThumbnail(url)).toBeNull();
    }
  });

  it("accepts only direct listing paths on the platform's own host", () => {
    const out = toListings(
      "letgo",
      [
        { title: "iPhone 15", link: "https://www.letgo.com/item/iphone-15-iid-1?srsltid=x" },
        { title: "iPhone 15", link: "https://www.letgo.com/ikinci-el-iphone-15-telefon-fiyat" },
        { title: "iPhone 15", link: "https://letgo.com.example.org/item/iphone-15-iid-2" },
        { title: "iPhone 15", link: "http://www.letgo.com/item/iphone-15-iid-3" },
      ],
      "iPhone 15",
    );
    expect(out.map((l) => l.url)).toEqual(["https://www.letgo.com/item/iphone-15-iid-1"]);
  });
});

describe("second hand: chat turn", () => {
  const answer = (site: string) => ({
    status: "ok",
    denial: null,
    planReason: null,
    rows: site.startsWith("letgo")
      ? [{ title: "iPhone 15 128 GB", link: "https://www.letgo.com/item/iphone-15-iid-1" }]
      : [
          {
            title: "iphone 15 mavi",
            link: "https://www.sahibinden.com/ilan/iphone-15-12345678/detay",
          },
        ],
  });

  it("does nothing for other accounts or ordinary messages", async () => {
    rows.mockReset();
    const deps = { env: ENV, store: memoryLiveStore() };
    expect(await planSecondHandTurn({} as never, turn("ikinci el iphone 15", 2), deps)).toBeNull();
    expect(await planSecondHandTurn({} as never, turn("iphone 15"), deps)).toBeNull();
    expect(rows).not.toHaveBeenCalled();
  });

  it("keeps content out of the message and gives a recorded exit on click", async () => {
    rows.mockReset();
    rows.mockImplementation(async (_db, input: { site: string }) => answer(input.site));
    const store = memoryLiveStore();
    const deps = { env: ENV, store };
    const plan = await planSecondHandTurn({} as never, turn("ikinci el iphone 15"), deps);
    expect(rows).toHaveBeenCalledTimes(2);
    expect(plan?.live).toMatchObject({ kind: "secondhand", status: "ok", shown: 2 });
    expect(JSON.stringify(plan?.live)).not.toContain("letgo.com");
    expect(parseChatLivePayload(plan?.live)?.kind).toBe("secondhand");
    expect(store.maxTtl()).toBeLessThanOrEqual(1800);
    const link = await resolveLiveChatLink(
      {} as never,
      { userId: 1, conversationId: CONVERSATION, ref: plan?.live.refs[0] ?? "" },
      deps,
    );
    expect(link.status).toBe("ok");
    expect(link.goPath).toMatch(new RegExp(`^/git/x/${CONVERSATION}/`));
  });
});
