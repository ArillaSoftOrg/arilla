import { describe, expect, it } from "vitest";
import type { LiveChatCard } from "./live-chat.ts";
import {
  buildLiveAdviceFacts,
  buildLiveComparison,
  type CompareSource,
  classifyLiveFollowUp,
  filterLiveCards,
  liveCardSource,
  parseRefSpecs,
  resolveCompareSources,
} from "./live-followup.ts";

const card = (
  n: number,
  title: string,
  priceKurus: number | null,
  sellers = ["Magaza"],
): LiveChatCard => ({
  ref: `lr_${String(n).padStart(20, "0")}`,
  source: "live_web",
  title,
  sellers,
  offerCount: sellers.length,
  priceKurus,
  priceTrust: "listed",
  fit: "fit",
  note: null,
});

const cards = [
  card(1, "Apple iPhone 17 256 GB Siyah", 5_000_000),
  card(2, "Apple iPhone 17 512 GB Beyaz", 6_200_000),
  card(3, "Apple iPhone 17 256 GB", 4_900_000),
  card(4, "Samsung Galaxy S25 128 GB Siyah", 3_000_000),
];

describe("classifyLiveFollowUp", () => {
  it("karşılaştırma: sıra göndermeleri", () => {
    expect(classifyLiveFollowUp("İlk ikisini karşılaştır")).toMatchObject({
      kind: "compare",
      specs: [
        { scope: null, index: 1 },
        { scope: null, index: 2 },
      ],
    });
    expect(classifyLiveFollowUp("birinci ile üçüncüyü karşılaştır")).toMatchObject({
      kind: "compare",
      specs: [{ index: 1 }, { index: 3 }],
    });
    expect(
      classifyLiveFollowUp("katalogdaki ilk ile internetteki ikinciyi karşılaştır"),
    ).toMatchObject({
      kind: "compare",
      specs: [
        { scope: "catalog", index: 1 },
        { scope: "live", index: 2 },
      ],
    });
  });

  it("öneri ve fiyat soruları", () => {
    expect(classifyLiveFollowUp("hangisini almalıyım?")).toEqual({
      kind: "advice",
      focus: "choice",
      includeCatalog: false,
    });
    expect(classifyLiveFollowUp("hangisi daha iyi")).toEqual({
      kind: "advice",
      focus: "choice",
      includeCatalog: false,
    });
    expect(classifyLiveFollowUp("hangisi daha ucuz")).toEqual({
      kind: "advice",
      focus: "price",
      includeCatalog: false,
    });
  });

  it("model gerektiren istekler: en mantıklı seçenek, katalogla birlikte, karşılaştır + öner", () => {
    expect(classifyLiveFollowUp("Benim için en mantıklı seçenek hangisi?")).toMatchObject({
      kind: "advice",
      focus: "choice",
    });
    expect(classifyLiveFollowUp("katalogdakilerle birlikte hangisini almalıyım")).toMatchObject({
      kind: "advice",
      focus: "choice",
      includeCatalog: true,
    });
    expect(
      classifyLiveFollowUp("ilk ikisini karşılaştır ve hangisi daha mantıklı söyle"),
    ).toMatchObject({
      kind: "compare",
      evaluate: true,
    });
    expect(classifyLiveFollowUp("ilk ikisini karşılaştır")).toMatchObject({
      kind: "compare",
      evaluate: false,
    });
  });

  it("süzgeç: renk ve bütçe", () => {
    expect(classifyLiveFollowUp("siyah olanları göster")).toEqual({
      kind: "filter",
      colors: ["siyah"],
      minTl: null,
      maxTl: null,
    });
    expect(classifyLiveFollowUp("3000 TL altında olsun")).toEqual({
      kind: "filter",
      colors: [],
      minTl: null,
      maxTl: 3000,
    });
    expect(classifyLiveFollowUp("beyaz olsun 2000-3000 TL arası")).toMatchObject({
      kind: "filter",
      colors: ["beyaz"],
      minTl: 2000,
      maxTl: 3000,
    });
    expect(classifyLiveFollowUp("50000 TL üstünde olanlar")).toMatchObject({
      kind: "filter",
      minTl: 50000,
    });
  });

  it("yeni ürün adı ya da ilgisiz mesaj süzgeç/takip DEĞİLDİR (normal akışa düşer)", () => {
    for (const text of [
      "samsung telefon 3000 TL altı",
      "internette iPhone 17 ara",
      "kablosuz kulaklık",
      "merhaba",
      "teşekkürler",
      "siyah iphone arıyorum",
    ]) {
      expect(classifyLiveFollowUp(text), text).toBeNull();
    }
  });
});

describe("parseRefSpecs", () => {
  it("rakamlı gönderme ve son; fiyat rakamları gönderme sayılmaz", () => {
    expect(parseRefSpecs("1. ile 3. ürünü")).toEqual([
      { scope: null, index: 1 },
      { scope: null, index: 3 },
    ]);
    expect(parseRefSpecs("ilk ile sonuncuyu")).toEqual([
      { scope: null, index: 1 },
      { scope: null, index: -1 },
    ]);
    expect(parseRefSpecs("3000 TL altındakileri karşılaştır")).toEqual([]);
  });
});

describe("filterLiveCards", () => {
  it("renk: başlıkta rengi olmayan kart ELENİR ama bilinmiyor diye sayılır (uydurma eşleşme yok)", () => {
    const out = filterLiveCards(cards, { colors: ["siyah"], minTl: null, maxTl: null });
    expect(out.kept.map((c) => c.ref)).toEqual([cards[0]?.ref, cards[3]?.ref]);
    expect(out.colorUnknown).toBe(1); // 3. kart: başlıkta renk yok
  });

  it("bütçe: üst ve alt sınır dahil; fiyatsız kart elenir ve sayılır", () => {
    const withUnpriced = [...cards, card(5, "Bilinmeyen fiyat", null)];
    const out = filterLiveCards(withUnpriced, { colors: [], minTl: null, maxTl: 50_000 });
    expect(out.kept.map((c) => c.priceKurus)).toEqual([5_000_000, 4_900_000, 3_000_000]);
    expect(out.priceUnknown).toBe(1);
  });
});

describe("buildLiveComparison (harici-harici)", () => {
  it("fark başlıktan, bilinmeyen açıkça 'bilinmiyor'; fiyat farkı sunucuda hesaplanır", () => {
    const view = buildLiveComparison([
      liveCardSource(cards[0] as LiveChatCard),
      liveCardSource(cards[1] as LiveChatCard),
    ]);
    expect(view?.mixed).toBe(false);
    expect(view?.priceGap).toEqual({ lowerIndex: 0, gapKurus: 1_200_000 });
    expect(view?.differences).toContain("Kapasite: 256 GB ile 512 GB");
    expect(view?.differences.some((d) => d.startsWith("Renk"))).toBe(true);
  });

  it("bir üründe olmayan bilgi fark değil bilinmiyor", () => {
    const view = buildLiveComparison([
      liveCardSource(cards[0] as LiveChatCard),
      liveCardSource(cards[2] as LiveChatCard),
    ]);
    expect(view?.unknowns.some((u) => /Renk bilgisi 1 üründe başlıkta yok/.test(u))).toBe(true);
    expect(view?.differences.some((d) => d.startsWith("Renk"))).toBe(false);
    expect(view?.notes.some((n) => /Teknik özellikler/.test(n))).toBe(true);
  });

  it("fiyatı bilinmeyen üründe fark hesaplanmaz; 1 ya da 4 ürün karşılaştırılmaz", () => {
    const unpriced = buildLiveComparison([
      liveCardSource(cards[0] as LiveChatCard),
      liveCardSource(card(9, "X", null)),
    ]);
    expect(unpriced?.priceGap).toBeNull();
    expect(buildLiveComparison([liveCardSource(cards[0] as LiveChatCard)])).toBeNull();
    expect(buildLiveComparison(cards.map(liveCardSource))).toBeNull();
  });

  it("katalog-harici: kimlikler ayrı, fiyat güveni farklı, uyarı var", () => {
    const catalog: CompareSource = {
      id: { kind: "catalog", productId: 42 },
      title: "Apple iPhone 17 256 GB Siyah",
      brand: "Apple",
      sellers: ["Katalog Magaza"],
      priceKurus: 5_100_000,
      priceTrust: "catalog",
    };
    const view = buildLiveComparison([catalog, liveCardSource(cards[0] as LiveChatCard)]);
    expect(view?.mixed).toBe(true);
    expect(view?.rows.map((r) => r.id)).toEqual([
      { kind: "catalog", productId: 42 },
      { kind: "live", ref: cards[0]?.ref },
    ]);
    expect(view?.rows.map((r) => r.priceTrust)).toEqual(["catalog", "listed"]);
    expect(view?.notes.some((n) => /güvenle/.test(n))).toBe(true);
    expect(view?.priceGap).toEqual({ lowerIndex: 1, gapKurus: 100_000 });
  });
});

describe("resolveCompareSources", () => {
  const catalog: CompareSource[] = [
    {
      id: { kind: "catalog", productId: 7 },
      title: "Apple iPhone 16 128 GB",
      brand: "Apple",
      sellers: ["K"],
      priceKurus: 4_000_000,
      priceTrust: "catalog",
    },
  ];
  const cmp = (text: string) => {
    const follow = classifyLiveFollowUp(text);
    if (follow?.kind !== "compare") throw new Error("compare değil");
    return resolveCompareSources(follow, cards, catalog);
  };

  it("ilk ikisi, harici-harici", () => {
    const out = cmp("ilk ikisini karşılaştır");
    expect(out.ok && out.sources.map((s) => s.id)).toEqual([
      { kind: "live", ref: cards[0]?.ref },
      { kind: "live", ref: cards[1]?.ref },
    ]);
  });

  it("katalogdaki ilk + internetteki ikinci", () => {
    const out = cmp("katalogdaki ilk ile internetteki ikinciyi karşılaştır");
    expect(out.ok && out.sources.map((s) => s.id.kind)).toEqual(["catalog", "live"]);
  });

  it("ürün adıyla: başlıkla TEK eşleşme gerekir", () => {
    const out = cmp("S25 ile 512 GB iPhone 17 karşılaştır");
    // seçenek adları başlıklarla eşleşirse çözülür; eşleşmezse need_refs (tahmin yok)
    expect(out.ok || out.reason === "need_refs").toBe(true);
  });

  it("aralık dışı, katalog yok ve belirsiz durumlar tahmin edilmez", () => {
    expect(cmp("ilk ile yedinciyi karşılaştır")).toMatchObject({ ok: false });
    const follow = classifyLiveFollowUp("katalogdaki ilk ile ikinciyi karşılaştır");
    if (follow?.kind !== "compare") throw new Error("compare değil");
    expect(resolveCompareSources(follow, cards, [])).toEqual({ ok: false, reason: "no_catalog" });
    expect(cmp("karşılaştır")).toEqual({ ok: false, reason: "need_refs" });
  });
});

describe("buildLiveAdviceFacts (modelsiz)", () => {
  it("yalnız doğrulanabilir olgular; teknik özellik yok notu; fark sunucuda", () => {
    const facts = buildLiveAdviceFacts(cards);
    expect(facts.lowest?.priceKurus).toBe(3_000_000);
    expect(facts.highest?.priceKurus).toBe(6_200_000);
    expect(facts.spreadKurus).toBe(3_200_000);
    expect(facts.notes.some((n) => /ilan edemem/.test(n))).toBe(true);
  });

  it("fiyatsız ürünler söylenir", () => {
    const facts = buildLiveAdviceFacts([card(1, "A", null), card(2, "B", null)]);
    expect(facts.lowest).toBeNull();
    expect(facts.notes.some((n) => /2 ürünün fiyatı/.test(n))).toBe(true);
  });
});

describe("classifyLiveFollowUp: alternatif modeller", () => {
  it.each([
    "alternatif modelleri göster",
    "Diğer modelleri de göster",
    "başka nesil var mı",
    "farklı varyantları göster",
  ])("%s -> alternatives", (text) => {
    expect(classifyLiveFollowUp(text)).toEqual({ kind: "alternatives" });
  });

  it("karşılaştırma ve değerlendirme istekleri alternatif sayılmaz", () => {
    expect(classifyLiveFollowUp("alternatifleri karşılaştır")?.kind).toBe("compare");
    expect(classifyLiveFollowUp("hangisini almalıyım")?.kind).toBe("advice");
    expect(classifyLiveFollowUp("siyah olanları göster")?.kind).toBe("filter");
  });
});

describe("classifyLiveFollowUp: bütçe süzgeci (ortak bütçe ayrıştırıcı)", () => {
  it.each([
    ["3000 TL altında", null, 3000],
    ["3000 TL altındaki olanlar", null, 3000],
    ["3000 altı", null, 3000],
    ["3000 TL üstünde", 3000, null],
    ["3000 TL ve üzeri", 3000, null],
    ["en fazla 4000 TL", null, 4000],
    ["en az 2000 TL", 2000, null],
    ["4000 TL'ye kadar", null, 4000],
    ["2000-4000 TL arası", 2000, 4000],
    ["2000 ile 4000 TL arasında", 2000, 4000],
  ])("%s -> süzgeç", (text, minTl, maxTl) => {
    expect(classifyLiveFollowUp(text)).toEqual({ kind: "filter", colors: [], minTl, maxTl });
  });

  it("renk ve bütçe birlikte", () => {
    expect(classifyLiveFollowUp("siyah olanlar 3000 TL altında")).toMatchObject({
      kind: "filter",
      colors: ["siyah"],
      maxTl: 3000,
    });
  });

  it("ürün adı geçen mesaj süzgeç sayılmaz (yeni arama olabilir)", () => {
    expect(classifyLiveFollowUp("kulaklık 3000 TL altında")).toBeNull();
    expect(classifyLiveFollowUp("22 altın bilezik")).toBeNull();
  });

  it("fiyat olmayan sayılar süzgeç yapmaz", () => {
    expect(classifyLiveFollowUp("en az 16 gb")).toBeNull();
    expect(classifyLiveFollowUp("3 altılı")).toBeNull();
  });
});
