import { describe, expect, it } from "vitest";
import { isChatImageRerankEnabled, orderBySimilarity } from "./image-rerank.ts";

const items = [
  { productId: 1, title: "Samba Spor Ayakkabı" },
  { productId: 2, title: "Pembe Spor Ayakkabı" },
  { productId: 3, title: "Nike Air Force 1 LV8" },
  { productId: 4, title: "Vektörsüz Ayakkabı" },
];
const scores = new Map([
  [1, 0.6],
  [2, 0.9],
  [3, 0.8],
]);
const ids = (list: { productId: number }[]) => list.map((item) => item.productId);

describe("gorsel benzerlik sirasi (karar 0340)", () => {
  it("esigi gecenleri one alir; alttakiler ve vektorsuzler eski sirada kalir", () => {
    expect(ids(orderBySimilarity(items, scores, 0.75))).toEqual([2, 3, 1, 4]);
  });

  it("tam urun kademesi benzerlikten once gelir", () => {
    expect(ids(orderBySimilarity(items, scores, 0.75, "Nike Air Force 1"))).toEqual([3, 2, 1, 4]);
  });

  it("hukuk onayi olmadan kapalidir", () => {
    expect(isChatImageRerankEnabled({})).toBe(false);
    expect(isChatImageRerankEnabled({ CHAT_IMAGE_RERANK: "on" })).toBe(false);
    expect(
      isChatImageRerankEnabled({
        CHAT_IMAGE_RERANK: "on",
        CHAT_IMAGE_RERANK_LEGAL_APPROVED: "true",
      }),
    ).toBe(true);
  });
});
