import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";

const outcome = (query: string, title: string) => titleOutcome(title, planQuery(query, S), S);

const BAG_TITLES = [
  "Laptop Sırt Çantası Su Geçirmez 15.6 inç",
  "Notebook Sırt Çantası USB Şarj Portlu",
  "Dizüstü Bilgisayar Çantası 14 inç",
  "Laptop Backpack Anti-Theft 17 inch",
  "Macbook Air 13 inç Laptop Sleeve Kılıf",
  "Bilgisayar Omuz Çantası Evrak",
  "Laptop Rucksack Daypack",
  "Laptop Taşıma Çantası Siyah",
];

const MAIN_TITLES = [
  "Lenovo Ideapad Slim 3 16 GB 512 GB SSD Dizüstü Bilgisayar",
  "ASUS Vivobook 15 Intel Core i5 Laptop",
  "Apple MacBook Air M2 13.6 inç Notebook",
  // Çanta kelimesi başlıkta var ama ürün laptop: hediye/kutu içeriği.
  "HP 250 G9 15.6 inç Dizüstü Bilgisayar + Çanta Hediyeli",
  "Monster Abra A5 Laptop Sırt Çantası Hediyeli",
];

describe("laptop sorgusunda çanta başlığı (baş ad denetimi)", () => {
  it.each(["dizüstü bilgisayar", "laptop", "notebook", "bilgisayar"])(
    "sorgu '%s': çanta başlığı ana ürün sayılmaz",
    (query) => {
      for (const title of BAG_TITLES) {
        expect(outcome(query, title), title).not.toBe("main");
      }
    },
  );

  it("çanta başlığı koşullu elemeye girer (havuz yeterliyse düşer, yoksa boş sonuç olmaz)", () => {
    for (const title of BAG_TITLES) {
      expect(outcome("dizüstü bilgisayar", title), title).toBe("conditional");
    }
  });

  it.each(["dizüstü bilgisayar", "laptop"])("sorgu '%s': gerçek laptop geriletilmez", (query) => {
    for (const title of MAIN_TITLES) {
      expect(outcome(query, title), title).toBe("main");
    }
  });

  it.each([
    "laptop çantası",
    "dizüstü bilgisayar çantası",
    "laptop sırt çantası",
    "laptop backpack",
  ])("sorgu '%s': çanta istenmişse çanta başlığı korunur", (query) => {
    for (const title of BAG_TITLES) {
      expect(outcome(query, title), title).toBe("main");
    }
  });
});
