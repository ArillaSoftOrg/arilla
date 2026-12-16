import { describe, expect, it } from "vitest";
import type { AdvisorView } from "../advisor/validate.ts";
import {
  checkSegment,
  type Segment,
  segmentKindCounts,
  segmentsFromAdvisor,
  segmentsFromResearch,
  verifySegments,
} from "./segments.ts";

const CTX = {
  shownTitles: ["Xiaomi Robot Vacuum S10 Robot Süpürge 4000 Pa", "Roborock Q7 Max Robot Süpürge"],
  query: "robot süpürge",
  brands: ["Xiaomi", "Roborock"],
};

const seg = (kind: Segment["kind"], text: string, refs: string[] = [], assembled?: boolean) =>
  ({ kind, text, refs, ...(assembled ? { assembled } : {}) }) as Segment;

describe("segments: parça-düzeyi doğrulama", () => {
  it("geçersiz parça yalnız kendisini düşürür; kalanlar gösterilir", () => {
    const v = verifySegments(
      [
        seg("G", "Lidar lazerle çevreyi tarar; kameralı sistemler ışığa daha duyarlıdır."),
        seg("P", "Başlıkta 4000 Pa yazıyor.", []), // kanıtsız
        seg("C", "Ortanca fiyat 219 TL.", [], true),
      ],
      CTX,
    );
    expect(v.segments.map((s) => s.kind)).toEqual(["G", "C"]);
    expect(v.dropped).toEqual([{ kind: "P", reason: "fact_without_evidence" }]);
  });
});

describe("segments: negatif regresyon (tür sızıntıları)", () => {
  it("G → P sızıntısı: gösterilen ürün adı, model kodu, fiyat, iç kimlik, bağlantı düşer", () => {
    const leaks = [
      "Xiaomi Robot Vacuum S10 gayet iyi temizler ve haritalar.",
      "S10 modelinde çift fırça sistemi bulunur ve daha sessizdir.",
      "Bu sınıf cihazlar yaklaşık 4.999 TL civarındadır.",
      "p3 numaralı ürün bu iş için daha uygundur herkese.",
      "Ayrıntı için https://ornek.com sayfasına bak.",
    ];
    for (const text of leaks) {
      expect(checkSegment(seg("G", text), CTX), text).toBe("general_leaks_product");
    }
  });

  it("açık tarih/yıl içeren 'genel bilgi' düşer (değişken bilgi G sayılamaz)", () => {
    expect(checkSegment(seg("G", "2026 yılında bu teknoloji standart hale geldi."), CTX)).toBe(
      "general_leaks_product",
    );
  });

  it("jenerik ve kategori düzeyinde teknik genel bilgi (marka/teknoloji/birim serbest) geçer", () => {
    for (const text of [
      "Lidar lazerle çevreyi tarar; kamera tabanlı sistemler görüntüden harita çıkarır ve ışığa duyarlıdır.",
      "120Hz yenileme hızı ve HDMI 2.1 portu oyun konsolu için anlamlıdır; 4K çözünürlük bunu tamamlar.",
    ]) {
      expect(checkSegment(seg("G", text), CTX), text).toBeNull();
    }
  });

  it("satıcı iddiası olgu (P) gibi sunulamaz; kaynaksız S düşer", () => {
    expect(checkSegment(seg("P", "Ürün orijinal ve garantili.", ["title"]), CTX)).toBe(
      "seller_claim_as_fact",
    );
    expect(checkSegment(seg("S", "Satıcıya göre garantili."), CTX)).toBe("seller_without_source");
    expect(checkSegment(seg("S", "Satıcıya göre garantili.", ["desc"]), CTX)).toBeNull();
  });

  it("hesaplanan parça sunucu kurmadıysa düşer (model rakamı C olamaz)", () => {
    expect(checkSegment(seg("C", "Y'den 1.200 TL pahalı."), CTX)).toBe("computed_not_server_built");
    expect(checkSegment(seg("C", "Y'den 1.200 TL pahalı.", [], true), CTX)).toBeNull();
  });

  it("çıkarım çekincesiz ya da kanıtsızsa düşer; çekinceli ve kanıta bağlıysa geçer", () => {
    expect(checkSegment(seg("I", "Bu cihaz oyunu akıcı oynatır.", ["title"]), CTX)).toBe(
      "inference_unhedged",
    );
    expect(checkSegment(seg("I", "Bu sınıf oyun için uygun olabilir.", []), CTX)).toBe(
      "inference_without_evidence",
    );
    expect(checkSegment(seg("I", "Bu sınıf oyun için uygun olabilir.", ["title"]), CTX)).toBeNull();
  });

  it("kullanıcı tavsiyesi ürün kimliğine/fiyata bağlanamaz; haricî iddia kaynaksız düşer", () => {
    expect(checkSegment(seg("U", "Bütçen için Roborock Q7 Max ideal."), CTX)).toBe(
      "user_leaks_product",
    );
    expect(
      checkSegment(seg("U", "Bütçeni göz önünde tutarak ilk iki kriteri önceleyebilirsin."), CTX),
    ).toBeNull();
    expect(checkSegment(seg("E", "Bağımsız testlerde sessiz bulundu."), CTX)).toBe(
      "external_without_source",
    );
    expect(checkSegment(seg("E", "Bağımsız testlerde sessiz bulundu.", ["c1"]), CTX)).toBeNull();
  });

  it("boş parça düşer", () => {
    expect(checkSegment(seg("G", "   "), CTX)).toBe("empty");
  });
});

describe("segments: mevcut kayıtlardan türetme (kayıt biçimi değişmez)", () => {
  const view = {
    summary: null,
    picks: [
      {
        item: "p1",
        productId: 1,
        slug: "a",
        title: "A",
        brand: null,
        store: null,
        priceTry: 100,
        priceApprox: false,
        label: "Öne çıkan seçim",
        reason: "Başlığa göre 4000 Pa.",
        caveat: null,
        refs: ["title"],
        claims: [
          { kind: "fact", text: "Başlıkta 4000 Pa yazıyor.", refs: ["title"] },
          { kind: "seller", text: "Satıcıya göre garantili.", refs: ["desc"] },
          { kind: "computed", text: "Ortancadan 50 TL ucuz.", refs: [], assembled: true },
          { kind: "inference", text: "Küçük daire için uygun olabilir.", refs: ["title"] },
          { kind: "unknown", text: "Pil ömrü belirtilmemiş.", refs: [] },
        ],
      },
    ],
    notes: [],
    advice: null,
    followUps: [],
    guidance: ["Lidar ve kamera navigasyonu farklı çalışır; ışık koşulları sonucu değiştirir."],
    tier: "title_only",
    scope: 8,
  } as unknown as AdvisorView;

  it("advisor claims → P/S/C/I, rehber → G; 'unknown' parça olmaz", () => {
    const segs = segmentsFromAdvisor(view);
    expect(segs.map((s) => s.kind)).toEqual(["G", "P", "S", "C", "I"]);
    expect(segmentKindCounts(segs)).toMatchObject({ P: 1, S: 1, C: 1, G: 1, I: 1, U: 0, E: 0 });
  });

  it("eski satır (claims yok): reason kanıta bağlı P olarak okunur", () => {
    const legacy = {
      ...view,
      guidance: undefined,
      picks: [{ ...(view.picks[0] as object), claims: undefined }],
    } as unknown as AdvisorView;
    expect(segmentsFromAdvisor(legacy).map((s) => s.kind)).toEqual(["P"]);
  });

  it("araştırma raporu → E (kaynak kimlikleriyle)", () => {
    const segs = segmentsFromResearch({
      verdict: [{ text: "Sessiz bulundu.", claimIds: ["c1"], inference: false }],
      sections: [{ sentences: [{ text: "Fırça tıkanıyor.", claimIds: [], inference: true }] }],
    });
    expect(segs.map((s) => s.kind)).toEqual(["E", "E"]);
    expect(verifySegments(segs, CTX).dropped).toEqual([
      { kind: "E", reason: "external_without_source" },
    ]);
  });
});
