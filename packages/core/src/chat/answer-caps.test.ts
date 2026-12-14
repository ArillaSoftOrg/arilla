import { describe, expect, it } from "vitest";
import { type ResultFact, validateAnswer } from "./answer.ts";

const facts: ResultFact[] = [
  {
    id: "p1",
    title: "Lenovo IDEAPAD Gaming 3 NVIDIA RTX 4050 WUXGA 165Hz Oyuncu Laptop",
    brand: "Lenovo",
    store: "Hepsiburada",
    price_try: 52999,
    offer_count: 2,
  },
];

const run = (text: string) =>
  validateAnswer(
    {
      paragraphs: [
        {
          text,
          evidence: [
            { item: "p1", field: "price", quote: "52999" },
            { item: "p1", field: "title", quote: "NVIDIA RTX 4050" },
          ],
        },
      ],
    },
    facts,
  );

describe("answer validator all-caps rule", () => {
  it("allows capitalised words that appear verbatim in the product title", () => {
    const verdict = run(
      "Lenovo IDEAPAD Gaming 3 başlığına göre NVIDIA RTX 4050 ekran kartı içeriyor; fiyatı 52.999 TL.",
    );
    expect(verdict.rejected).toEqual([]);
  });

  it("still rejects shouting that is not a product name", () => {
    const verdict = run(
      "Lenovo Gaming 3 için NVIDIA RTX 4050 var; fiyatı 52.999 TL ve FIRSAT ÜRÜNÜDÜR kaçırma.",
    );
    expect(verdict.rejected).toEqual(["all_caps"]);
  });
});
