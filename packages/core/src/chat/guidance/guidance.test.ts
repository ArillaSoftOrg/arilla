import { describe, expect, it } from "vitest";
import {
  classifyGuidanceText,
  dropRepeatedGuidance,
  guidanceApplies,
  isChatGuidanceEnabled,
  parseGuidance,
  usesFormalAddress,
  validateGuidance,
  withGuidance,
} from "./guidance.ts";

const shown = {
  shownTitles: [
    "Anker 737 PowerCore 24000 mAh 140W Taşınabilir Şarj Cihazı",
    "Xiaomi 20000 mAh 22.5W Hızlı Şarj Powerbank",
  ],
};
const none = { shownTitles: [] as string[] };

describe("guidance: serbest genel bilgi (yasak kelime listesi yok)", () => {
  it("marka, teknoloji, rakam ve birimi genel bilgide serbest birakir", () => {
    const text =
      "Kapasite mAh ile verilir ama hücre 3,7 V'ta, USB çıkışı 5 V'ta çalıştığı için dönüşüm kaybı olur; 20.000 mAh'lik bir ünite pratikte genellikle 12.000-14.000 mAh kullanılabilir enerji verir. USB-C PD ve GaN gibi teknolojiler yüksek watt'lı çıkışlarda önemlidir.";
    expect(classifyGuidanceText(text, none)).toBeNull();
    const out = validateGuidance([{ kind: "general", text }], none);
    expect(out.segments).toEqual([text]);
    expect(out.rejected).toEqual([]);
  });

  it("performans ve kalite sozcugu tek basina reddedilmez", () => {
    const text = "Hızlı şarj performansı, kablonun ve cihazın desteklediği protokole bağlıdır.";
    expect(classifyGuidanceText(text, none)).toBeNull();
  });
});

describe("guidance: sunucu bagimsiz siniflandirir (negatif regresyon)", () => {
  it("G->P sizintisi: model 'general' dese de gosterilen urun basligina atif reddedilir", () => {
    const text =
      "Anker 737 PowerCore modeli 140W çıkış verdiği için dizüstü bilgisayarı da şarj eder.";
    expect(classifyGuidanceText(text, shown)).toBe("shown_product_overlap");
    const out = validateGuidance([{ kind: "general", text }], shown);
    expect(out.segments).toEqual([]);
    expect(out.rejected).toEqual(["shown_product_overlap"]);
  });

  it("model kodu tek basina eslesse de urun atfi sayilir", () => {
    const text =
      "PowerCore serisinden 737 numaralı cihaz iyi bir seçim olabilir. A1289 kodlu olan da var.";
    expect(classifyGuidanceText(text, { shownTitles: ["Anker A1289 Powerbank 10000 mAh"] })).toBe(
      "shown_product_overlap",
    );
  });

  it("urun kimligi (p1) metinde reddedilir", () => {
    expect(classifyGuidanceText("p2 numaralı ürün bu iş için daha uygun duruyor.", none)).toBe(
      "internal_id",
    );
  });

  it("TL tutari etiketi 'general' olsa da reddedilir (degisken bilgi)", () => {
    expect(
      classifyGuidanceText("Bu sınıfta fiyatlar genelde 800 TL civarında seyreder.", none),
    ).toBe("price_amount");
    expect(classifyGuidanceText("Fiyat ₺1.299 seviyesinde.", none)).toBe("price_amount");
    expect(classifyGuidanceText("Yaklaşık 750 lira ödemen gerekir.", none)).toBe("price_amount");
  });

  it("acik yil/tarih (guncel bilgi) reddedilir, kapasite rakamlari reddedilmez", () => {
    expect(classifyGuidanceText("2026 itibarıyla en yeni standart bu şekilde.", none)).toBe(
      "explicit_date",
    );
    expect(classifyGuidanceText("20.000 mAh ve 65 W değerlerine bakılır.", none)).toBeNull();
  });

  it("guncel/degisken ve yuksek riskli etiketli parcalar gosterilmez (dogrulayici yok)", () => {
    const out = validateGuidance(
      [
        { kind: "volatile", text: "Şu an en çok satan modeller değişiyor, kampanyalara bakın." },
        {
          kind: "high_stakes",
          text: "Bebeğe bu ürünü vermeden önce dozaj ve yaş sınırını kontrol et.",
        },
        { kind: "about_shown", text: "Listedeki ilk ürün daha iyi bir seçenek olabilir." },
      ],
      none,
    );
    expect(out.segments).toEqual([]);
    expect(out.rejected).toEqual(["label_not_general", "label_not_general", "label_not_general"]);
  });

  it("bilinmeyen etiket en siki sinifa sayilir", () => {
    const parsed = parseGuidance({
      guidance: [{ kind: "whatever", text: "Genel bilgi parçası var burada." }],
    });
    expect(parsed[0]?.kind).toBe("high_stakes");
    expect(validateGuidance(parsed, none).segments).toEqual([]);
  });

  it("baglanti, HTML, arayuz kurali ve BUYUK HARF reddedilir", () => {
    expect(classifyGuidanceText("Detaylar için https://ornek.com sayfasına bak.", none)).toBe(
      "markup_or_link",
    );
    expect(classifyGuidanceText("<b>Kalın</b> yazılmış bir genel açıklama.", none)).toBe(
      "markup_or_link",
    );
    expect(classifyGuidanceText("Bu tür powerbankleri hemen satın al ve kullan.", none)).toBe(
      "ui_rule",
    );
    expect(classifyGuidanceText("BU BİR ÇOK KULLANICI İÇİN YETERLİ KAPASİTEDİR", none)).toBe(
      "ui_rule",
    );
  });

  it("bos ya da cok uzun parca reddedilir", () => {
    expect(classifyGuidanceText("kısa", none)).toBe("empty_or_long");
    expect(classifyGuidanceText("a ".repeat(600), none)).toBe("empty_or_long");
  });
});

describe("guidance: sinirlar ve parca bagimsizligi", () => {
  it("tek gecersiz parca yalniz kendisini dusurur", () => {
    const good =
      "Çıkış gücü watt cinsindendir; cihazın ihtiyacından düşük bir çıkış şarjı yavaşlatır.";
    const out = validateGuidance(
      [
        { kind: "general", text: "Fiyat 500 TL civarı." },
        { kind: "general", text: good },
      ],
      none,
    );
    expect(out.segments).toEqual([good]);
    expect(out.rejected).toEqual(["price_amount"]);
  });

  it("en cok 4 parca ve toplam sinir uygulanir; tekrar atilir", () => {
    const mk = (n: number) => `Genel bilgi parçası numarası ${"x".repeat(n)} ile yazıldı.`;
    const out = validateGuidance(
      [mk(1), mk(2), mk(3), mk(4), mk(5)].map((text) => ({ kind: "general" as const, text })),
      none,
    );
    expect(out.segments).toHaveLength(4);
    expect(out.rejected).toEqual(["total_limit"]);
    const dup = validateGuidance(
      [
        { kind: "general", text: mk(1) },
        { kind: "general", text: mk(1) },
      ],
      none,
    );
    expect(dup.segments).toHaveLength(1);
  });

  it("bayrak: yalniz acik ve listedeki kullanici; yildiz kabul edilmez", () => {
    const base = { CHAT_GUIDANCE: "on", CHAT_GUIDANCE_USERS: "1, 7" };
    expect(isChatGuidanceEnabled(7, base)).toBe(true);
    expect(isChatGuidanceEnabled(2, base)).toBe(false);
    expect(isChatGuidanceEnabled(2, { ...base, CHAT_GUIDANCE_USERS: "*" })).toBe(false);
    expect(isChatGuidanceEnabled(1, { CHAT_GUIDANCE_USERS: "1" })).toBe(false);
  });

  it("sema genisletmesi kok alan ekler ve orijinali degistirmez", () => {
    const schema = { type: "object", required: ["a"], properties: { a: { type: "string" } } };
    const out = withGuidance(schema) as { required: string[]; properties: Record<string, unknown> };
    expect(out.required).toContain("guidance");
    expect(out.properties.guidance).toBeDefined();
    expect(Object.keys(schema.properties)).toEqual(["a"]);
  });
});

describe("guidance: gosterim kosulu", () => {
  const base = {
    kind: "turn",
    fallbackReason: null,
    action: "clarify",
    research: false,
    comparing: false,
  };
  it("netlestirme motoru turu degistirse de (source=fallback, neden yok) rehber kalir", () => {
    expect(guidanceApplies(base)).toBe(true);
  });
  it("model hatasi, answer, arastirma ve karsilastirma turunda gosterilmez", () => {
    expect(guidanceApplies({ ...base, fallbackReason: "invalid_json" })).toBe(false);
    expect(guidanceApplies({ ...base, action: "answer" })).toBe(false);
    expect(guidanceApplies({ ...base, research: true })).toBe(false);
    expect(guidanceApplies({ ...base, comparing: true })).toBe(false);
    expect(guidanceApplies({ ...base, kind: "provider_error" })).toBe(false);
  });
});

describe("guidance: hitap tutarliligi", () => {
  it("resmi hitap (siz, -siniz, -iniz) tanir; sen hitabi gecer", () => {
    expect(usesFormalAddress("Oyun için kullanacaksınız.")).toBe(true);
    expect(usesFormalAddress("İhtiyaçlarınız doğrultusunda seçin.")).toBe(true);
    expect(usesFormalAddress("Size uygun olanı bulalım.")).toBe(true);
    expect(usesFormalAddress("Oyun için kullanacaksan yenileme hızına bak.")).toBe(false);
    expect(usesFormalAddress("Cihazının pil kapasitesine göre seç.")).toBe(false);
  });
  it("resmi hitaplı ama doğru ve faydalı parça KAYBOLMAZ; yalnız sayılır", () => {
    const text = "Oyun odaklı kullanacaksanız yenileme hızı ve giriş gecikmesi akıcılığı belirler.";
    expect(classifyGuidanceText(text, { shownTitles: [] })).toBeNull();
    const out = validateGuidance([{ kind: "general", text }], { shownTitles: [] });
    expect(out.segments).toEqual([text]);
    expect(out.formalAddress).toBe(1);
  });
});

describe("guidance: tekrar önleme (konuşma hafızası)", () => {
  const earlier = [
    "Powerbank kapasitesi mAh ile ölçülür; gerçek şarj sayısı voltaj dönüşümü ve ısı kaybına bağlıdır.",
  ];
  it("önceki rehberi yeniden yazan parçayı eler, yeni bilgiyi korur", () => {
    const repeat =
      "Powerbank kapasitesi mAh olarak ölçülür, voltaj dönüşümü ve ısı kaybı nedeniyle gerçek şarj sayısı değişir.";
    const fresh =
      "Çıkış gücü watt cinsinden verilir; laptop gibi yüksek güç isteyen cihazlar için protokol uyumu da gerekir.";
    expect(dropRepeatedGuidance([repeat, fresh], earlier)).toEqual([fresh]);
  });
  it("önceki rehber yoksa hiçbir şey elenmez", () => {
    expect(dropRepeatedGuidance(["a b c d e f g"], [])).toEqual(["a b c d e f g"]);
  });
});

describe("guidance: gösterilen ürüne atıf — yanlış ret ve sızıntı (gerçek katalog başlıkları)", () => {
  const titles = [
    "Xiaomi Robot Vacuum S10 Akıllı Robot Süpürge",
    "Xiaomi Robot Vacuum S10+ Robot Süpürge Beyaz",
    "Xiaomi LiPower Xiaomi Mi Vacuum S10 ve S10+ Robot Süpürge Bataryası 6400MAH Pil",
    "Akıllı Robot Süpürge Wi-Fi Bağlantı Vacuum S10T 8000PA Yüksek Çekim Gücü",
    "Xiaomi S10T Robot Süpürge Lidar Lds Sensör",
    "Xiaomi S10T Robot Süpürge Şarj İstasyonu",
  ];
  const ctx = { shownTitles: titles, query: "Robot süpürge" };

  it("kategori sözcüklerini içeren genel rehber yanlışlıkla reddedilmez", () => {
    expect(
      classifyGuidanceText(
        "Robot süpürge listelerinde yedek parça ve aksesuarlar bütün cihazlarla karışık çıkabilir; ürünün tam cihaz mı parça mı olduğuna bakmak gerekir.",
        ctx,
      ),
    ).toBeNull();
    expect(
      classifyGuidanceText(
        "Akıllı robot süpürge seçerken haritalama teknolojisi ve evin zemin türü belirleyicidir.",
        ctx,
      ),
    ).toBeNull();
  });

  it("belirli bir gösterilen ürüne atıf yapan parça hâlâ düşer (G→P sızıntısı)", () => {
    expect(
      classifyGuidanceText(
        "Xiaomi Robot Vacuum modeli haritalamada başarılıdır ve halıda iyi iş görür.",
        ctx,
      ),
    ).toBe("shown_product_overlap");
    expect(
      classifyGuidanceText("Xiaomi S10T Robot Süpürge Lidar sensörü ile hızlı haritalar.", ctx),
    ).toBe("shown_product_overlap");
  });
});

describe("guidance: kısa model kodu atfı (canlı bulgu: S10/S10+ varyant iddiası)", () => {
  const ctx = {
    shownTitles: [
      "Xiaomi Robot Vacuum S10 Akıllı Robot Süpürge",
      "Xiaomi Robot Vacuum S10+ Robot Süpürge Beyaz",
      "Xiaomi S10T Robot Süpürge Lidar Lds Sensör",
    ],
    query: "bütçem en fazla 12000 tl",
  };
  it("gösterilen kısa model koduyla ürün varyantı iddiası düşer", () => {
    expect(
      classifyGuidanceText(
        "S10 ve S10+ gibi aynı serinin modelleri arasında Plus çift döner paspas başlığıyla gelir.",
        ctx,
      ),
    ).toBe("shown_product_overlap");
  });
  it("rakamla başlayan ölçü ve birimler genel bilgide serbesttir", () => {
    expect(
      classifyGuidanceText(
        "Oyun için 120Hz tazeleme ve HDMI 2.1 desteği, 4K çözünürlükte akıcılığı belirler.",
        {
          shownTitles: ["Örnek TV 4K 120Hz HDMI 2.1 Akıllı Televizyon 55 inç"],
          query: "televizyon",
        },
      ),
    ).toBeNull();
  });
});

describe("guidanceApplies: answer turu (karar 0311)", () => {
  const base = { kind: "turn", fallbackReason: null, research: false, comparing: false };
  it("doğrulanmış ürün cevabında rehber yok; doğrulanamayan cevapta var", () => {
    expect(guidanceApplies({ ...base, action: "answer", answerUsable: true })).toBe(false);
    expect(guidanceApplies({ ...base, action: "answer", answerUsable: false })).toBe(true);
    expect(guidanceApplies({ ...base, action: "search" })).toBe(true);
  });
});
