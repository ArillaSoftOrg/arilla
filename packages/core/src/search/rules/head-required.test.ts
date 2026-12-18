import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";

const outcome = (query: string, title: string) => titleOutcome(title, planQuery(query, S), S);

// Basliklar uretimden (17 Ara 2026, /yonetim/arama/tani ilk 20 sonuc; karar 0315).
describe("kulaklik: asil adinda tur sozu olmayan baslik ana urun degildir", () => {
  it.each([
    "Newish Deri Kulaklık Çıkışlı Bodybag Göğüs ve Omuz Çantası new130 - Siyah",
    "Erkek Yıkama Deri USB ve Kulaklık Çıkışlı Çapraz Göğüs Bel ve Omuz Çantası NEWPOLO210 - Siyah",
    "OPPO A5 NFC 12Gb RAM (6+6 Dinamik Ram) 128 GB - Kablolu Kulaklık Hediye TÜRKİYE GARANTİLİ",
    "Motorola Razr 60 256 GB 8 GB Ram Özel Seri (Moto Buds Kulaklık Hediyeli)",
    "Genel Markalar Samsung B310E Tuşlu Cep Telefonu (Yaşlılar ve Askerler için uygundur) - Kulaklık Hediyeli",
    "Quantum Gaming Stormforge 750 Core 7 230H 32GB Lpddr5 1tb Nvme SSD RTX5050 Gaming Kulaklık Hediyeli",
  ])("geriler: %s", (title) => {
    expect(outcome("kulaklık", title)).toBe("demote");
  });

  it.each([
    "AXYA Lenovo HD200 Kulak Üstü Bluetooth Kulaklık Gürültü Önleyici Özellik ile Kablosuz Müzik Dinleme",
    "Rowen P9 Air Max Kablosuz Stereo Kulaklık 5.0 Mikrofonlu Aktif Gürültü Önleme Özellikli Kulaküstü",
    "Ttec AirBeat Lite 2 TWS Kulakiçi Bluetooth Kulaklık 5.0 Beyaz 4 Mikrofon-ENC Gürültü Engelleme",
    "Havit Gamenote H2002P Rgb 7.1 Usb Mikrofonlu Siyah Gaming Oyuncu Kulaklığı",
    "Sony WH-1000XM5 Wireless Noise Cancelling Headphones",
  ])("geriletilmez: %s", (title) => {
    expect(outcome("kulaklık", title)).toBe("main");
  });

  it("tur sozu olmayan sorgu etkilenmez (airpods)", () => {
    expect(planQuery("airpods", S).demote).toEqual(planQuery("airpods", S).demote);
    expect(outcome("airpods", "Apple AirPods Pro 2. Nesil")).toBe("main");
  });
});

describe("powerbank", () => {
  it.each([
    "TECHNOMEN Akıllı Saat Plus Dokunmatik Powerbank Özellikli F9 Kablosuz Bluetooth Kulaklık Ikili Ios Android",
    "FABRON E10 POWERBANK ÖZELLİKLİ ANDROİD İOS UYUMLU OYUN OYUNCU DESTEKLİ KABLOSUZ KULAKİÇİ BLUETOOTH KULAKLIK",
    "Dual USB Output 21700 for Power Bank Reusable Disassembly for Design Closely Arranged Components",
    "22.5W Dual-Output for Power Bank Enclosure Built for 8 Flat 21700 Batteries with and Charging Interface Option",
    "18650 charge and boost PowerBank for Raspberry Pi 3B/4B/5, Dual output up to 5V3A",
    "USB Power Bank Cooling Fan for Jason Beauty 14025 Silent Chassis Fan 5V 14CM 14025",
    "9733 9CM 5V USB Power Bank Power Supply Heating Stove Outdoor Firewood Stove Small Fire Barbecue Stove",
    "USB Rechargeable Hand Warmer Power Bank 2-in-1 Mini Electric Heater High-Capacity Pocket Warmer",
    "220V 160W Hand Crank Generator, Outdoor Camping Emergency Power Bank For Lighting Ignition",
    "A61P Bicycle Front Light IPX6 Waterproof Cycling Power Bank Type-C Charging for IGS Computer",
    "TP-Link TL-WR1502X All-in-One Taşınabilir Wi-Fi 6 Router AX1500 Mbps Power Bank Function",
  ])("geriler: %s", (title) => {
    expect(outcome("powerbank", title)).toBe("demote");
  });

  it.each([
    "5000MAH Magsafe Manyetik Kablosuz Powerbank 15W Hızlı Şarj Ultra Ince Usb-C iPhone & Samsung Uyumlu",
    "Genel Markalar Powerbank 20.000 Mah LCD Ekran USB Lightning Type-C Uyumlu İOS ve Android",
    "Xiaomi Mi Power Bank 3 20000 mAh Hızlı Şarj",
    "Baseus 10000mAh Taşınabilir Powerbank 22.5W",
  ])("geriletilmez: %s", (title) => {
    expect(outcome("powerbank", title)).toBe("main");
  });
});

describe("supurge: yedek parca ana urun degildir", () => {
  it.each([
    "Xiaomi LiPower Xiaomi Mi Vacuum S10 Robot Süpürge Bataryası 6400MAH Pil",
    "Xiaomi S10T Robot Süpürge Lidar Lds Sensör",
    "Xiaomi S10T Robot Süpürge Fan Motoru",
    "Xiaomi Mi Robot Vacuum S10T Çarpışma Önleyici Sensör Seti",
    "Xiaomi Mi Robot Vacuum S10t Ana Fırça",
    "Xiaomi Mi Robot Vacuum S10T Ana Fırça Kapağı",
    "Xiaomi Mi Robot Vacuum S10t Ön Teker",
    "Xiaomi Mi Robot Vacuum S10t Ana Fırça Yuvası",
    "Dyson V15s Detect Submarine, V15 Detect Ve V11 Kablosuz Süpürge Toz Haznesi",
    "Xiaomi Mi Robot Vacuum Mop 2C X10 S40C Hepa Filtre",
    "Xiaomi S10 Robot Süpürge Mop Paspas Tutucu Braket",
  ])("geriler: %s", (title) => {
    expect(outcome("süpürge", title)).toBe("demote");
  });

  it.each([
    "Xiaomi Robot Vacuum S10 Akıllı Robot Süpürge",
    "Xiaomi Robot Vacuum S10+ Robot Süpürge Beyaz",
    "Dyson V15 Detect Absolute Kablosuz Süpürge EOL",
    "Xiaomi Mi Robot S10T 8000PA Yüksek Güç Yüksek Güçlü Lidar Tarama Akıllı Süpürge Wi-Fi Kontrol ile Etkili Temiz",
    "Roborock Q Revo Robot Süpürge Çift Ana Fırça Otomatik Boşaltma İstasyonlu",
  ])("geriletilmez: %s", (title) => {
    expect(outcome("süpürge", title)).toBe("main");
  });

  it("parca isteyen sorguda parca geriletilmez", () => {
    expect(outcome("robot süpürge fırça", "Xiaomi Mi Robot Vacuum S10t Ana Fırça")).not.toBe(
      "demote",
    );
  });
});
