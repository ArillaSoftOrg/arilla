import { describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT as S } from "./builtin.ts";
import { titleOutcome } from "./classify.ts";
import { planQuery } from "./plan.ts";

const outcome = (q: string, title: string) => titleOutcome(title, planQuery(q, S), S);

describe("laptop, kulaklik, saat, supurge, kamera yeni kapsam", () => {
  it.each([
    ["laptop", "LENOVO LOQE Ryzen 7 16GB DDR5 1TB SSD RTX 4050 15.6 Inç Gaming Laptop"],
    ["kulaklık", "Sony WH-1000XM5 Bluetooth Kablosuz Kulaklık"],
    ["akıllı saat", "Xiaomi Watch S3 Akıllı Saat Gümüş"],
    ["süpürge", "Roborock S8 Robot Süpürge ve Paspas"],
    ["kamera", "Canon EOS R50 Fotoğraf Makinesi 18-45 mm Lens Kit"],
  ])("ana urun korunur: %s", (q, title) => {
    expect(outcome(q, title)).toBe("main");
  });

  it.each([
    ["laptop", "Laptop CPU Cooling Fan For Dell Inspiron 7710"],
    [
      "laptop",
      "Purple Galaxy Nebula Space Large Extended Mouse Pad Non-Slip Rubber Desk Mat With Stitched Edges For Gaming Laptop Desktop",
    ],
    ["kulaklık", "Wood Gaming Headset Stand 3 Layers Universal Holder"],
    ["kulaklık", "100PCS 6.35mm Jack Stereo Female Headphone Socket"],
    ["akıllı saat", "Charger Dock Cradle for Suunto 7 Smart Watch"],
    ["süpürge", "Robot Süpürge Mop Pad Yedek Paspas Bezi"],
    ["kamera", "Telescopic Camera Bracket Wall Mount"],
    ["kamera", "Camera Tripod Aluminium 150 cm"],
  ])("aksesuar ve parca geriler: %s | %s", (q, title) => {
    expect(outcome(q, title)).toBe("demote");
  });
});

describe("kit lensi makinenin parcasidir", () => {
  it.each([
    "Canon EOS R50 Fotoğraf Makinesi Lens Kit",
    "Sony A6400 Aynasız Fotoğraf Makinası Lens Kit",
  ])("makine + lens kit ana urun: %s", (title) => {
    expect(outcome("kamera", title)).toBe("main");
  });

  it.each(["Telefon Kamera Lens Kit 3 in 1 Geniş Açı", "Canon 50mm Lens Fotoğraf Makinesi İçin"])(
    "lens aksesuari gerilemeye devam eder: %s",
    (title) => {
      expect(outcome("kamera", title)).toBe("demote");
    },
  );
});

describe("onayli aday yuzeyleri (8 Ara 2026)", () => {
  it.each([
    ["kamera", "Camera Gimbal Stabilizer Handheld"],
    ["kamera", "DSLR Camera Repair Parts Flex Cable"],
    ["kulaklık", "Headphone Cord Replacement 3.5mm"],
    ["laptop", "Laptop Sticker Decal Self Adhesive Skin"],
    ["laptop", "Laptop Wall Mount Bracket"],
    ["telefon", "Telefon Araç Mount Tutucu"],
    ["parfüm", "Parfüm Dispenser Şişesi"],
    ["powerbank", "Powerbank Storage Bag Organizer"],
    ["koltuk", "Koltuk Pillowcase Yastık Kılıfı Quilt"],
    ["tablet", "Tablet Funda Samsung Tab A9"],
    ["süpürge", "Vacuum Solenoid Valve 12V"],
  ])("geriler: %s | %s", (q, title) => {
    expect(outcome(q, title)).toBe("demote");
  });
});
