import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";

const outcome = (query: string, title: string) => titleOutcome(title, planQuery(query, S), S);

describe("telefon aramasinda gercek canli ilgisiz basliklar ana urun sayilmaz (karar 0294)", () => {
  it.each([
    "Fibaks iPhone 12 13 14 15 Air Plus Pro Max Manyetik Standlı Deri Magsafe Cüzdan Telefon Arkası Kartlık",
    "Woyax Qı2 Kablosuz Şarj Standı Katlanabilir Iphone-Iwatch-Airpods Uyumlu 15W Hızlı Telefon Kulaklık Saat",
    "Case 4U Apple iPhone 12 / 13 / 14 / 15 / 16 Serisi ile Uyumlu Deri Cüzdan MagSafe Telefon Arkası Kartlık Siyah",
    "IKEA Bergenes Ahşap Bambu Cep Telefonu ve Tablet Tutucu Stand Dayanıklı Yapı",
  ])("%s", (title) => {
    expect(outcome("telefon", title)).not.toBe("main");
    expect(outcome("iphone 15", title)).not.toBe("main");
  });
  it.each([
    "Philips E2101P Tuşlu Cep Telefonu",
    "Apple iPhone 15 128 GB Siyah",
    "Samsung Yenilenmiş Samsung Galaxy S24 Plus Mermer Gri Cep Telefonu - A Kalite",
    "Xiaomi Redmi 13 8GB RAM 256GB Pembe",
  ])("ana urun kalir: %s", (title) => {
    expect(outcome("telefon", title)).toBe("main");
  });
  it("laptop aramasinda sogutucu stand ana urun degil", () => {
    expect(outcome("bilgisayar", "Dizüstü Bilgisayar Soğutucu Stand RGB")).not.toBe("main");
  });
  it("kilif istenince kilif aksesuar kipinde kalir", () => {
    expect(planQuery("iphone 15 kılıf", S).mode).toBe("accessory");
  });
});
