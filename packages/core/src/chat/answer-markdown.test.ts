import { describe, expect, it } from "vitest";
import { answerText, type ResultFact, validateAnswer } from "./answer.ts";

const FACTS: ResultFact[] = [
  {
    id: "p1",
    title: "Philips XC3131 Dikey Süpürge",
    brand: "Philips",
    store: "Trendyol",
    price_try: 4999,
    offer_count: 2,
  },
  {
    id: "p2",
    title: "Arzum AR4100 Dikey Süpürge",
    brand: "Arzum",
    store: "Hepsiburada",
    price_try: 3499,
    offer_count: 1,
  },
];

const EVIDENCE = [
  { item: "p1", field: "price", quote: "4999" },
  { item: "p2", field: "price", quote: "3499" },
];

const table = (rows: string[]) =>
  ["### Fiyatlar", "", "| Ürün | Fiyat | Mağaza |", "|---|---|---|", ...rows].join("\n");

const check = (text: string) =>
  validateAnswer({ paragraphs: [{ text, evidence: EVIDENCE }] }, FACTS);

describe("rich answer validation (karar 0274)", () => {
  it("keeps line breaks of a grounded comparison table", () => {
    const text = table([
      "| Philips XC3131 | 4.999 TL | Trendyol |",
      "| **Arzum AR4100** | 3.499 TL | Hepsiburada |",
    ]);
    const verdict = check(text);
    expect(verdict.rejected).toEqual([]);
    expect(answerText(verdict.answer as NonNullable<typeof verdict.answer>)).toBe(text);
  });

  it("rejects swapped prices, swapped stores and unknown products in rows", () => {
    for (const row of [
      "| Philips XC3131 | 3.499 TL | Trendyol |",
      "| Philips XC3131 | 4.999 TL | Hepsiburada |",
      "| Dyson V15 | 4.999 TL | Trendyol |",
      "| Dikey Süpürge | 4.999 TL | Trendyol |",
    ]) {
      expect(check(table([row])).rejected).toEqual(["table_row_mismatch"]);
    }
  });

  it("list numbers are not evidence claims, but claims inside lists still fail", () => {
    const list =
      "Fiyata göre sıra:\n1. Arzum AR4100: **3.499 TL**\n2. Philips XC3131: **4.999 TL**";
    expect(check(list).rejected).toEqual([]);
    expect(
      check("- Başlıkta ağırlık belirtilmemiş\n- Philips modelinin emişi daha güçlü").rejected,
    ).toEqual(["forbidden_claim"]);
    expect(check("Ayrıntı için [buraya](/x) bakabilirsin, iki ürün var.").rejected).toEqual([
      "url",
    ]);
  });
});
