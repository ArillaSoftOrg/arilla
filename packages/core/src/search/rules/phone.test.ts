import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";
import { validateSnapshot } from "./repository.ts";

const outcome = (query: string, title: string) => titleOutcome(title, planQuery(query, S), S);

describe("phone yedek parca ve aksesuar kapsami", () => {
  it("set gecerli", () => expect(validateSnapshot(S)).toEqual([]));

  it.each([
    "iPhone 11 Ekran Modülü",
    "LCD Touch Screen Digitizer For Samsung A06",
    "iPhone 11 Arka Kapağı",
    "Rear Housing For Realme C55",
    "Samsung A54 Şarj Soketi",
    "Charging Port Board For Samsung Galaxy A01",
    "iPhone 12 Yedek Kamera",
    "iPhone 12 SIM Tepsisi",
    "Sim Card Tray For Huawei P20",
    "iPhone 12 Ahize Hoparlörü",
    "Earpiece Speaker For Huawei P30",
    "Power Button Flex For Xiaomi Poco M3",
    "Telefon Tamir Seti 25 Parça",
    "Telefon Süsü Boncuklu",
    "Kawaii Phone Lanyard Keychain",
    "PUBG Game Trigger L1 R1",
    "iPhone 13 Yedek Kasa",
    "Vibrator Flex For Samsung Galaxy M10",
  ])("ana telefon aramasinda geriler: %s", (title) => {
    for (const query of ["telefon", "iphone 11"]) expect(outcome(query, title)).toBe("demote");
  });

  it.each([
    "iphone 11 ekran modülü",
    "telefon şarj soketi",
    "iphone 12 sim tepsisi",
    "phone lanyard",
    "telefon süsü",
    "telefon tamir seti",
    "iphone 13 yedek kasa",
    "samsung a54 digitizer",
  ])("aksesuar aramasinda ceza yok: %s", (query) => {
    const plan = planQuery(query, S);
    expect(plan.mode).toBe("accessory");
    expect(plan.demote).toEqual([]);
  });

  it.each([
    "Apple iPhone 13 128 GB + Telefon Süsü",
    "Xiaomi Redmi Telefon 8 GB with Repair Tools",
    "Samsung Telefon 128 GB Telefon Askısı Hediyeli",
    "Yenilenmiş iPhone 11 64 GB Siyah",
    "Yenilenmiş Samsung Galaxy S21 128 GB (A Kalite)",
    "iPhone 15 Pro Üçlü Kamera Modülü 48 MP",
    "Smartphone 6.7 inch LCD Touch Screen Dual SIM 5000mAh",
    "Telefon Type-C Charging Port, Stereo Dual Speaker",
    "Gaming Smartphone X-axis Linear Vibration Motor, Shoulder Triggers",
    "Smartphone Titanium Middle Frame, Glass Back, Camera Module",
    "Cep Telefonu Çift SIM Yuvası Cam Arka Kapak 50 MP Kamera",
  ])("ana telefon korunur: %s", (title) => {
    for (const query of ["telefon", "iphone 13"]) expect(outcome(query, title)).toBe("main");
  });

  it.each(["tablet", "akıllı saat", "laptop", "kulaklık", "kamera", "süpürge"])(
    "yeni siniflar baska turde uygulanmaz: %s",
    (query) => {
      const added = planQuery(query, S).ruleIds.filter((id) =>
        /:(screen_part|back_cover|charge_port|camera_module|sim_tray|speaker_part|internal_flex|repair_tool|phone_charm|game_trigger|phone_housing|vibration_motor)$/.test(
          id,
        ),
      );
      expect(added).toEqual([]);
    },
  );

  it("model adiyla tur tespiti", () => {
    expect(planQuery("iphone 15 pro max", S).headType).toBe("phone");
    for (const query of [
      "samsung galaxy s24",
      "redmi note 13",
      "google pixel 8",
      "galaxy z flip 6",
    ]) {
      expect(planQuery(query, S).headType).toBe("phone");
      expect(outcome(query, "Samsung A54 Şarj Soketi")).toBe("demote");
      expect(outcome(query, "Samsung Galaxy S24 256 GB Siyah")).toBe("main");
    }
    for (const query of [
      "galaxy tab s9",
      "galaxy watch 7",
      "redmi buds 5",
      "pixel watch 2",
      "redmi pad",
    ]) {
      expect(planQuery(query, S).headType).not.toBe("phone");
    }
  });

  it("mevcut sinir: tur sozuyle baslayan ifade tur bagli yuzey olamaz (phone charm)", () => {
    expect(outcome("telefon", "Beaded Phone Charm Pendant")).toBe("main");
  });

  it.each([
    "Cep Telefonu Tamir Seti Dahil",
    "Samsung Galaxy S24 256 GB Kamera Lens Koruyucu Dahil",
    "iPhone 13 128 GB Kılıf Dahil",
    "Smartphone 8 GB Phone Cooler Included",
  ])("kutu icerigi (dahil/included) ana telefonu geriletmez: %s", (title) => {
    expect(outcome("telefon", title)).toBe("main");
  });

  it.each([
    "iPhone 15 Pro Kamera Lens Koruyucu",
    "Camera Lens Protector for Xiaomi Mix Flip2",
    "SIM Ejector Pin for iPhone",
    "Magnetic Phone Cooler",
    "Telefon Kılıfı Ekran Koruyucu Dahil",
  ])("lens koruyucu, sim ignesi ve sogutucu geriler: %s", (title) => {
    expect(outcome("telefon", title)).toBe("demote");
  });

  it.each([
    "iPhone 11 Pro Max Şarj Soketi",
    "Platform Uniform Heating Station for iPhone 11-17 Motherboard Desoldering Repair Tools",
    "BGA reballing stencil kit for iphone X/11/12 series motherboard",
    "TBK 202 LCD Screen Separator Tool Disassembly for IPhone X 11",
    "TBK 202 Screen Separator Tool Screen Removing Installing Opening Phone Fixture for IPhone X",
  ])("arada model ya da aciklama olsa da geriler: %s", (title) => {
    expect(outcome("iphone 11", title)).toBe("demote");
  });

  it.each([
    "Yenilenmiş iPhone 13 Pro Max Pil Sağlığı %90",
    "iPhone 11 Pro Max 256 GB Siyah",
    "Apple iPhone 11 64 GB Aksesuarsız Kutu",
    "iPhone 11 Pro Max 6.5 inç OLED Ekran",
  ])("model nitelemeli ana telefonda yeni yanlis gerileme yok: %s", (title) => {
    expect(outcome("iphone 11", title)).toBe("main");
  });
});
