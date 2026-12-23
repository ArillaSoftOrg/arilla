import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { planQuery } from "./plan.ts";
import { ROLE_FIT_BUNDLE, ROLE_FIT_TARGET, roleFit, roleFitPatterns } from "./role-fit.ts";

const ON = { SEARCH_ROLE_FIT: "on" };
const fit = (query: string, title: string) => {
  const p = roleFitPatterns(planQuery(query, S), S, ON);
  if (!p) throw new Error(`desen yok: ${query}`);
  return roleFit(title, p);
};

describe("roleFit: paket icerigi ve hedef ayrimi (karar 0265)", () => {
  it("bayrak kapaliyken ya da ana urun sorgusunda desen yok", () => {
    expect(roleFitPatterns(planQuery("laptop çantası", S), S, {})).toBeNull();
    expect(roleFitPatterns(planQuery("laptop", S), S, ON)).toBeNull();
  });

  it.each([
    ["laptop çantası", "Lenovo IdeaPad Slim 3 Dizüstü Bilgisayar 83K20073TR +Boz Çanta"],
    ["laptop bag", "HP 250 G9 15.6 inç Laptop + Snertech Çanta"],
    ["laptop çantası", "Monster Abra A5 Laptop Hediyeli Çanta"],
    [
      "laptop bag",
      'Asus Tuf Gaming F16 Core 5 512GB SSD 16" Fhd+ 144Hz Windows 11 Pro Laptop + Elektropasaj Çanta',
    ],
    ["laptop bag", 'MSI Cyborg 15 i5 512GB SSD 15.6" FHD Gaming Laptop & PER4 Çanta'],
    ["laptop bag", "ASUS TUF A15 R7 512GB SSD FHD 144Hz W11 Laptop - Webzone Çanta"],
    ["telefon kılıfı", "Apple iPhone 15 128 GB Akıllı Telefon + Kılıf"],
    ["süpürge filtresi", "Dyson V8 Dikey Süpürge with Filter"],
  ])("paket cihaz: '%s' -> %s", (query, title) => {
    expect(fit(query, title)).toBe(ROLE_FIT_BUNDLE);
  });

  it.each([
    ["telefon kılıfı", "Tempered Glass Screen Protector For iPhone 15 Pro Max Case Friendly"],
    ["laptop bag", "Laptop Cooling Pad Stand Fan For Bag Travel"],
  ])("baska urunun hedefi: '%s' -> %s", (query, title) => {
    expect(fit(query, title)).toBe(ROLE_FIT_TARGET);
  });

  it.each([
    ["laptop çantası", "Canaris Laptop Sırt Çantası 15.6 Inç Üniversite"],
    ["laptop bag", "Dark Cotton Omuz Postacı 15.6 Laptop Okul Seyahat Pamuk Çanta"],
    ["laptop bag", "Laptop Çantası - Siyah 15.6 Inç"],
    ["laptop çantası", "15.6 inç Laptop Çantası + Mouse Pad Seti"],
    ["laptop bag", "Laptop Sleeve Bag + Charger Pouch"],
    ["telefon kılıfı", "iPhone 15 için Şeffaf Kılıf"],
    ["telefon kılıfı", "Silikon Kılıf + Ekran Koruyucu iPhone 15"],
    ["telefon kılıfı", "Case for iPhone 15 Pro Max"],
    ["telefon kılıfı", "For iPhone 15 Pro Max Case Silicone"],
    ["laptop çantası", "Lenovo IdeaPad 15.6 inç Dizüstü Bilgisayar"],
  ])("gercek aksesuar ve sinif sozu olmayan: '%s' -> %s", (query, title) => {
    expect(fit(query, title)).toBe(1);
  });
});
