import { describe, expect, it } from "vitest";
import { queryContentIneligibility } from "./interpretation-eligibility.ts";
import { normalizeQueryText } from "./normalize.ts";
import { identifierOrSecretReason } from "./query-privacy.ts";

const reason = (raw: string) => identifierOrSecretReason(normalizeQueryText(raw));

describe("identifierOrSecretReason", () => {
  it.each([
    ["bolunmus kimlik", "tc 123 456 789 01"],
    ["bolunmus siparis no", "siparis 1234 5678 99"],
    ["spec yogun (9 rakam, bilinen yanlis pozitif)", "iphone 15 pro max 256 gb 2024"],
  ])("id_like: %s", (_label, raw) => {
    expect(reason(raw)).toBe("id_like");
  });

  it.each([
    ["AIza anahtari", "AIzaSyD-abcdefghijklmnopqrstuvwxyz12"],
    ["sk- anahtari", "sk-proj_abcdefgh"],
    ["ghp_ anahtari", "ghp_abcdefghij"],
    ["password=", "password=hunter2"],
    ["şifre:", "şifre: Gizli123"],
    ["api key", "api key: xyz"],
    ["JWT", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig"],
    ["uzun onaltilik", "deadbeefcafebabe0042"],
    ["uzun karisik parca", "galaxys24ultra512gb"],
  ])("secret_like: %s", (_label, raw) => {
    expect(reason(raw)).toBe("secret_like");
  });

  it.each([
    "siyah elbise",
    "iphone 15 pro max kılıf",
    "nike air force 1 42 numara",
    "samsung galaxy s24 ultra 512 gb",
    "rtx 4090 ekran kartı 24gb",
    "skechers koşu ayakkabısı",
    "iphone15promax",
    "sm-s928bzkctur",
    "hamile pantolonu",
    "",
  ])("kimlik/sir degil: %s", (raw) => {
    expect(reason(raw)).toBeNull();
  });
});

/** Karar 0279: model kodu bağlamı. Modele/araştırmaya giden süzgeç (`queryContentIneligibility`). */
const gate = (raw: string) => queryContentIneligibility(normalizeQueryText(raw));

describe("model kodu ile kisisel veri ayrimi (karar 0279)", () => {
  it.each([
    "Dyson V8 Absolute mi Philips XC3131 mi?",
    "Dyson V8 Absolute ve Philips 3000 Serisi XC3131 karşılaştırması",
    "Arzum AR4075 ile Philips XC8057 karşılaştır",
    "Samsung QE55S95D incele",
    "Sony WH-1000XM5 mi WH-1000XM4 mü?",
    "Intel i7-14700K ile AMD Ryzen 7 7800X3D karşılaştır",
    "Bosch WGA142X0TR özellikleri nelerdir?",
    "Shark IP1251 araştır",
    "Canon EOS R50 alınır mı?",
    "Philips HD9270/90 ile Tefal XL ES9200 karşılaştır",
    "LG OLED65C34LA mı Sony XR-65A80L mi",
    "Hikvision DS-2CD2143G2-I kamera incele",
    "Apple MacBook Air M3 ile Lenovo ThinkPad X1 Carbon Gen 12",
    "RTX 4070 Super ile RX 7800 XT karşılaştır",
    "Game Garaj Slayer 81855 TL RTX 5070 16GB 1TB 2.4GHz neden daha iyi",
    "Apple iPhone 16 Pro 128 GB 74149 TL ile Samsung Galaxy S24 37333 TL fark",
  ])("urun sorgusu gecer: %s", (raw) => {
    expect(gate(raw)).toBeNull();
  });

  it.each([
    ["TC kimlik, bitisik", "TC 12345678901 ile Dyson XC3131 al"],
    ["TC kimlik, bolunmus", "Sony WH-1000XM5 tc 123 456 789 01"],
    ["IBAN, bolunmus", "Philips XC3131 iban TR33 0006 1005 1978 6457 8413 26"],
    ["IBAN, bitisik", "TR330006100519786457841326 Dyson V8"],
    ["kart numarasi", "Dyson V8 kart 4111 1111 1111 1111"],
    ["telefon", "Dyson V8 ara 0532 123 45 67"],
    ["e-posta", "Dyson V8 ali@ornek.com adresine yaz"],
    ["seri no, rakamli", "Dyson V8 seri no 123456"],
    ["seri no, urun koduna benzer", "seri numarasi XC3131 olan Philips"],
    ["IMEI", "Samsung S24 imei 356938035643809"],
    ["uzun seri parcasi", "Philips SN12345678901 garanti"],
    ["siparis no", "siparis no AB1234 Dyson iade"],
    ["anahtar", "Sony WH-1000XM5 password=hunter2"],
    ["cok rakam yigini", "Samsung QE55S95D 1 2 3 4 5 6 7 8 9"],
  ])("kisisel/cihaza ozgu veri engellenir: %s", (_label, raw) => {
    expect(gate(raw)).not.toBeNull();
  });

  it("rakamsiz baglam kelimesi engellemez; rakamla birlikteyse belirsizlik gizlilik lehine cozulur", () => {
    expect(gate("robot süpürge seri numarası nerede yazar")).toBeNull();
    expect(gate("Dyson V8 seri numarası nerede yazar")).toBe("id_like");
  });

  it("depolama kapisi (varsayilan) sikidir: model kodu istisnasi uygulanmaz", () => {
    const q = normalizeQueryText("Dyson V8 Absolute ve Philips 3000 Serisi XC3131 karşılaştır");
    expect(identifierOrSecretReason(q)).toBe("id_like");
    expect(identifierOrSecretReason(q, { modelCodes: true })).toBeNull();
  });

  it("ozel nitelikli veri model koduyla birlikte yine engellenir", () => {
    expect(gate("Philips XC3131 hamile için")).toBe("sensitive");
  });
});
