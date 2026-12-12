import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";

const outcome = (query: string, title: string) => titleOutcome(title, planQuery(query, S), S);

describe("tek kelimelik marka aramasi (iphone) aksesuari/uyumlu cihazi geriler", () => {
  it.each([
    "iPhone 15 Pro Max Kılıf Şeffaf",
    "iPhone 15 için Ekran Koruyucu Temperli Cam",
    "iPhone Şarj Kablosu 1m",
    "Magsafe iPhone Cüzdan Kılıfı",
    "Apple iPhone 11 Ekran Modülü",
  ])("iphone: %s", (title) => {
    expect(outcome("iphone", title)).toBe("demote");
  });
  it.each(["Apple iPhone 15 128 GB Siyah", "iPhone 13 256 GB Yenilenmiş"])(
    "ana ürün kalır: %s",
    (t) => {
      expect(outcome("iphone", t)).toBe("main");
    },
  );
});
