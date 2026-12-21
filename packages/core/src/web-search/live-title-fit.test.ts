import { describe, expect, it } from "vitest";
import { assessTitleFit } from "./live-title-fit.ts";

const main = (query: string, title: string): boolean => assessTitleFit(query, title).isMain;

describe("assessTitleFit: sorgunun hedeflediği ürün türüne göre bağlamsal uygunluk", () => {
  describe("klavye aramasında", () => {
    const query = "klavye";
    it("gerçek klavyeler ana ürün", () => {
      for (const title of [
        "Logitech G Pro Mekanik Oyuncu Klavyesi",
        "Razer BlackWidow V4 Mechanical Gaming Keyboard",
        "Apple Magic Keyboard Türkçe Q",
        "Retro Klavye Tasarımlı Mekanik Klavye", // tür sözü niteleyiciden sonra yine geçer: baş isim klavye
      ]) {
        expect(main(query, title), title).toBe(true);
      }
    });

    it("switch seti, mousepad, tuş kapağı ana ürün değil (kural motoru, aşağı iner)", () => {
      for (const title of [
        "Mekanik Klavye Switch Seti 90 Adet Kailh Box Red Switch",
        "Gateron Yellow Pro Switch 110 Adet Hot-Swap Klavye Switch",
        "Oyuncu Mousepad XL 90x40 Klavye Altlığı Kaymaz Taban",
        "Mouse Pad Keyboard Mat Desk Pad",
        "Klavye Tuş Kapağı Keycap Seti PBT 104 Tuş",
      ]) {
        const fit = assessTitleFit(query, title);
        expect(fit.isMain, title).toBe(false);
        expect(fit.outcome, title).toBe("demote");
      }
    });

    it("yapboz: tür sözü TEMA niteleyicisi olarak geçiyor, ürün klavye değil", () => {
      for (const title of [
        "Klavye Tasarımlı Yapboz 1000 Parça Puzzle",
        "1000 Parça Puzzle Yapboz Klavye Temalı",
        "Klavye Desenli Yapboz",
      ]) {
        const fit = assessTitleFit(query, title);
        expect(fit.theme, title).toBe(true);
        expect(fit.isMain, title).toBe(false);
      }
    });
  });

  describe("kulaklık aramasında", () => {
    it("kulaklığın kendisi ana ürün; kılıf ve yedek ped değil", () => {
      expect(main("kulaklık", "Sony WH-1000XM5 Kablosuz Kulaklık")).toBe(true);
      expect(main("kulaklık", "JBL Tune 510BT Bluetooth Kulaklık Siyah")).toBe(true);
      for (const title of [
        "Sony WH-1000XM5 için Kulaklık Kılıfı Taşıma Çantası",
        "AirPods Pro 2 Kulaklık Kılıfı Silikon Koruyucu",
        "WH-1000XM4 İçin Yedek Kulaklık Pedi Ear Pads",
        "Yedek Ped Kulak Yastığı Kulaklık Süngeri",
        "Kulaklık Askısı Standı Masaüstü",
      ]) {
        const fit = assessTitleFit("kulaklık", title);
        expect(fit.isMain, title).toBe(false);
        expect(fit.outcome, title).toBe("demote");
      }
    });

    it("kullanıcı aksesuarı İSTİYORSA aynı ürünler ana ürün olur (genel yasak yok)", () => {
      const kilif = assessTitleFit(
        "kulaklık kılıfı",
        "Sony WH-1000XM5 için Kulaklık Kılıfı Taşıma Çantası",
      );
      expect(kilif.accessoryQuery).toBe(true);
      expect(kilif.requestedClassHit).toBe(true);
      expect(kilif.isMain).toBe(true);
      // aynı sorguda kulaklığın kendisi artık hedef değil
      const phones = assessTitleFit("kulaklık kılıfı", "Sony WH-1000XM5 Kablosuz Kulaklık");
      expect(phones.requestedClassHit).toBe(false);
      expect(phones.isMain).toBe(false);

      const ped = assessTitleFit(
        "kulaklık yedek ped",
        "WH-1000XM4 İçin Yedek Kulaklık Pedi Ear Pads",
      );
      expect(ped.isMain).toBe(true);
      expect(assessTitleFit("kulaklık yedek ped", "Sony WH-1000XM5 Kablosuz Kulaklık").isMain).toBe(
        false,
      );
    });
  });

  describe("iPhone aramasında", () => {
    it("telefon ana ürün; kılıf, ekran koruyucu, kablo değil", () => {
      expect(main("iphone 17", "Apple iPhone 17 256 GB Akıllı Telefon")).toBe(true);
      expect(main("iphone 17", "iPhone 15 Pro Max 512GB Natural Titanium")).toBe(true);
      for (const title of [
        "iPhone 17 Kılıf Şeffaf Silikon",
        "iPhone 17 Pro Max MagSafe Uyumlu Kılıf",
        "iPhone 17 Ekran Koruyucu Temperli Cam",
        "iPhone 17 Şarj Kablosu Lightning",
        "Apple Telefon Kılıfı iPhone 17 Uyumlu",
      ]) {
        expect(main("iphone 17", title), title).toBe(false);
      }
    });

    it("'Aksesuarsız Kutu' yokluktur: telefon ana ürün kalır", () => {
      expect(main("iphone 17", "Apple iPhone 17 256 GB Cep Telefonu Aksesuarsız Kutu")).toBe(true);
      expect(
        assessTitleFit("iphone 17", "Apple iPhone 17 256 GB Aksesuarsız Kutu").partOrAccessory,
      ).toBe(false);
    });

    it("'iPhone 17 kılıf' sorgusunda kılıf ana ürün, telefon değil", () => {
      expect(main("iphone 17 kılıf", "iPhone 17 Kılıf Şeffaf Silikon")).toBe(true);
      expect(main("iphone 17 kılıf", "Apple iPhone 17 256 GB Akıllı Telefon")).toBe(false);
    });
  });

  describe("switch aramasında", () => {
    it("switch ürünleri korunur: konsol, ağ switch'i, Joy-Con, klavye switch'i", () => {
      for (const title of [
        "Nintendo Switch OLED Model Oyun Konsolu",
        "TP-Link TL-SG1008D 8 Port Gigabit Switch",
        "Cisco Catalyst 24 Port Switch",
        "Nintendo Switch Joy-Con Çift Kontrolcü",
        "Gateron Yellow Pro Switch 110 Adet Hot-Swap Klavye Switch",
      ]) {
        expect(main("switch", title), title).toBe(true);
      }
    });

    it("yalnız Switch'in kılıfı ana ürün değildir", () => {
      expect(main("switch", "Nintendo Switch Oyun Kılıfı Taşıma Çantası")).toBe(false);
    });
  });

  describe("açık olumsuzluk", () => {
    it("'kılıf olmayan / hariç' sınıfı DIŞLAR (exclude), diğer aksesuar yine aşağı iner", () => {
      expect(
        assessTitleFit("kılıf olmayan iphone 17", "iPhone 17 Kılıf Şeffaf Silikon").outcome,
      ).toBe("exclude");
      expect(assessTitleFit("iphone 17 kılıf hariç", "iPhone 17 Kılıf Silikon").outcome).toBe(
        "exclude",
      );
      expect(assessTitleFit("iphone 17 kılıf hariç", "iPhone 17 Şarj Kablosu").outcome).toBe(
        "demote",
      );
      expect(main("iphone 17 kılıf hariç", "Apple iPhone 17 256 GB")).toBe(true);
    });
  });

  describe("genel yasak yok", () => {
    it("aynı başlık sorguya göre farklı karar alır", () => {
      const title = "Mekanik Klavye Switch Seti 90 Adet Kailh Box Red Switch";
      expect(main("klavye", title)).toBe(false);
      expect(main("switch", title)).toBe(true);
    });

    it("tema sözü yalnız tür sözünün HEMEN ardından gelirse tetiklenir", () => {
      // "tasarımlı" başka bir sözcüğü niteliyor: tür sözü baş isim
      expect(assessTitleFit("klavye", "Ergonomik Tasarımlı Mekanik Klavye").theme).toBe(false);
      expect(assessTitleFit("klavye", "Mekanik Klavye Tasarımlı Oyuncu Seti Klavye").theme).toBe(
        false,
      );
    });

    it("tür bilinmeyen sorguda tema denetimi uygulanmaz (uydurma yok)", () => {
      expect(assessTitleFit("puzzle", "Klavye Tasarımlı Yapboz").theme).toBe(false);
    });
  });

  describe("bilinen sınırlar (mevcut kural motoru; DEĞİŞTİRİLMEDİ, karakterizasyon)", () => {
    it("'klavye switch' sorgusunda switch ürününü kural motoru aşağı iter (katalogla aynı davranış)", () => {
      const fit = assessTitleFit(
        "klavye switch",
        "Gateron Yellow Pro Switch 110 Adet Hot-Swap Klavye Switch",
      );
      expect(fit.outcome).toBe("demote");
      expect(fit.accessoryQuery).toBe(false);
    });

    it('Türkçe "Klavye Bilek Desteği" mevcut motorda ana ürün görünür (İngilizce "Wrist Rest" yakalanır)', () => {
      expect(main("klavye", "Klavye Bilek Desteği Jel")).toBe(true);
      expect(main("klavye", "Klavye Bilek Dayanağı Ergonomik")).toBe(true);
      expect(main("klavye", "Keyboard Wrist Rest Gel Pad")).toBe(false);
    });

    it("kural setinin tanımadığı türde (matkap) aksesuar ana ürün görünür", () => {
      const fit = assessTitleFit(
        "matkap",
        "BHBD-9 Pcs. Tile Drill Drill Set Of Glass Drill Bits Set Hexagon Tile",
      );
      expect(fit.headType).toBe("machine");
      expect(fit.isMain).toBe(true);
    });
  });

  it("deterministik: aynı girdi aynı sonuç", () => {
    const a = assessTitleFit("klavye", "Klavye Tasarımlı Yapboz 1000 Parça");
    const b = assessTitleFit("klavye", "Klavye Tasarımlı Yapboz 1000 Parça");
    expect(a).toEqual(b);
  });
});

describe("düzeltme B ve C (karar 0321)", () => {
  it("B: kutu içeriği (hediyeli aparat) ürünü parça yapmaz; gerçek aksesuar yine ayrılır", () => {
    expect(assessTitleFit("televizyon", 'Onvo 32" LED Tv Askı Aparatı Hediyeli').certainty).toBe(
      "main",
    );
    expect(assessTitleFit("iphone 17", "iPhone 17 Kılıf Şeffaf Silikon").certainty).toBe("other");
  });

  it("C: aksesuar sorgusunda sınıf doğrulanamıyorsa 'uncertain' (ana değil, ilgisiz de değil)", () => {
    const fit = assessTitleFit("bebek arabası", "Bebek Arabası Travel Sistem");
    expect(fit.certainty).toBe("uncertain");
    expect(fit.isMain).toBe(false);
  });
});
