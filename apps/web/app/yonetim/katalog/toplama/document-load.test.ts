import { describe, expect, it } from "vitest";
import { COLLECTION_PAGE_PATH as HEADER_PATH } from "../../../../security-headers.ts";
import {
  COLLECTION_PAGE_PATH,
  COLLECTION_PAGE_PATHS,
  COLLECTION_TRENDYOL_PATH,
  loadedAsDocumentAt,
  needsReloadForCollection,
  scheduledTickAllowed,
} from "./document-load.ts";

describe("loadedAsDocumentAt", () => {
  it("belge toplama sayfasinda yuklendiyse dogru", () => {
    expect(
      loadedAsDocumentAt("https://manicepte.com/yonetim/katalog/toplama", COLLECTION_PAGE_PATH),
    ).toBe(true);
    expect(
      loadedAsDocumentAt(
        "https://manicepte.com/yonetim/katalog/toplama/?x=1",
        COLLECTION_PAGE_PATH,
      ),
    ).toBe(true);
  });

  it("panelden istemci gecisiyle gelindiyse (ilk belge baska yol) yanlis", () => {
    expect(
      loadedAsDocumentAt("https://manicepte.com/yonetim/katalog/urunler", COLLECTION_PAGE_PATH),
    ).toBe(false);
    expect(loadedAsDocumentAt("https://manicepte.com/yonetim/ingest", COLLECTION_PAGE_PATH)).toBe(
      false,
    );
  });

  it("bilinmeyen ya da bozuk adres guvenli tarafta kalir", () => {
    expect(loadedAsDocumentAt(undefined, COLLECTION_PAGE_PATH)).toBe(false);
    expect(loadedAsDocumentAt("", COLLECTION_PAGE_PATH)).toBe(false);
    expect(loadedAsDocumentAt("not a url", COLLECTION_PAGE_PATH)).toBe(false);
  });

  it("otomatik yeniden yukleme yalniz baska yoldan gelinmisse; kayit yoksa dongu yok", () => {
    expect(needsReloadForCollection("https://manicepte.com/yonetim/katalog/urunler")).toBe(true);
    expect(needsReloadForCollection("https://manicepte.com/yonetim/katalog/toplama")).toBe(false);
    expect(needsReloadForCollection(undefined)).toBe(false);
    expect(needsReloadForCollection("")).toBe(false);
  });

  it("karar 0230: iki yol da toplama sayfasi; yeniden yukleme su anki yola gore", () => {
    const ty = "https://manicepte.com/yonetim/katalog/toplama/trendyol";
    expect(loadedAsDocumentAt(ty, COLLECTION_PAGE_PATHS)).toBe(true);
    expect(loadedAsDocumentAt(ty, COLLECTION_PAGE_PATH)).toBe(false);
    expect(needsReloadForCollection(ty, COLLECTION_TRENDYOL_PATH)).toBe(false);
    expect(needsReloadForCollection(ty, COLLECTION_PAGE_PATH)).toBe(true);
    expect(
      needsReloadForCollection(
        "https://manicepte.com/yonetim/katalog/urunler",
        COLLECTION_TRENDYOL_PATH,
      ),
    ).toBe(true);
    // Toplama disi yolda asla yeniden yukleme yok.
    expect(needsReloadForCollection("https://manicepte.com/yonetim", "/yonetim/katalog")).toBe(
      false,
    );
  });

  it("CSP basligindaki yol ile ayni", () => {
    expect(HEADER_PATH).toBe(COLLECTION_PAGE_PATH);
  });
});

describe("scheduledTickAllowed (karar 0288)", () => {
  const base = {
    autoEnabled: true,
    armed: true,
    visible: true,
    loadedAsDocument: true,
    anyBusy: false,
    running: false,
  };

  it("yalniz yonetici bu sekmede etkinlestirdiyse yoklar", () => {
    expect(scheduledTickAllowed(base)).toBe(true);
    // Sunucu bayragi acik, sekme gorunur ve hazir olsa bile: etkinlestirilmediyse BASLAMAZ.
    expect(scheduledTickAllowed({ ...base, armed: false })).toBe(false);
  });

  it("diger her kosul tek basina engeller", () => {
    for (const key of ["autoEnabled", "visible", "loadedAsDocument"] as const) {
      expect(scheduledTickAllowed({ ...base, [key]: false })).toBe(false);
    }
    expect(scheduledTickAllowed({ ...base, anyBusy: true })).toBe(false);
    expect(scheduledTickAllowed({ ...base, running: true })).toBe(false);
  });
});
