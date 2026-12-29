import { describe, expect, it } from "vitest";
import { liveCondition } from "./live-condition.ts";

describe("liveCondition: yenilenmiş / ikinci el etiketi", () => {
  it("gerçek E2E başlıkları", () => {
    expect(
      liveCondition({ title: "Apple Yenilenmiş G1 iPhone 15 Pro 256 GB Akıllı Telefon" }),
    ).toBe("refurbished");
    expect(
      liveCondition({
        title: "Apple Yenilenmis iPhone 15 Pro 256 GB Siyah Titanyum (12 Ay Garantili) - A Kalite",
      }),
    ).toBe("refurbished");
    expect(
      liveCondition({ title: "Apple iPhone 15 128 GB Siyah – İkinci El, %100 Pil Sağlığı" }),
    ).toBe("second_hand");
  });

  it("başlıkta işaret yok ama mağaza yenilenmiş cihaz satıyor (Myrefurbished)", () => {
    expect(liveCondition({ title: "Apple iPhone 15", seller: "Myrefurbished" })).toBe(
      "refurbished",
    );
    expect(
      liveCondition({
        title: "Apple iPhone 15 - Pembe / 128GB / Çevre dostu",
        seller: "Myrefurbished",
      }),
    ).toBe("refurbished");
  });

  it("sağlayıcının durum alanı ve mağaza sayfası ayrıntıları", () => {
    expect(liveCondition({ title: "iPhone 15", secondHandCondition: "yenilenmiş" })).toBe(
      "refurbished",
    );
    expect(
      liveCondition({ title: "iPhone 15", details: ["Yenilenmiş ürün", "12 ay garanti"] }),
    ).toBe("refurbished");
    expect(liveCondition({ title: "iPhone 15", secondHandCondition: "Kullanılmış" })).toBe(
      "second_hand",
    );
  });

  it("yenilenmiş, ikinci elden önce gelir", () => {
    expect(liveCondition({ title: "İkinci El Yenilenmiş iPhone 15" })).toBe("refurbished");
  });

  it("yeni ürün ya da bilinmeyen durum: etiket YOK (yeni iddiası da yok)", () => {
    expect(liveCondition({ title: "APPLE iPhone 15", seller: "n11" })).toBeNull();
    expect(liveCondition({ title: "Apple iPhone 15 Pro Max", seller: "Teknosa" })).toBeNull();
    expect(liveCondition({ title: null, seller: null })).toBeNull();
  });

  it("olumsuz ve benzer sözcükler yanlış etiketlenmez", () => {
    expect(liveCondition({ title: "Yenilenmemiş sıfır iPhone 15" })).toBeNull();
    expect(liveCondition({ title: "Apple iPhone 15 Yenileme Garantisi Dahil" })).toBeNull();
  });
});
