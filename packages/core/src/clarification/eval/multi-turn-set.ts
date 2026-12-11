/**
 * Cok turlu netlestirme senaryolari (karar 0283, asama 0). TASLAK: etiketler yapay zeka taslagidir
 * (insan etiketi yok) ve modelin cikislari GERCEK kayit degil, gercekci taklitlerdir; asama 6'da
 * onayli kucuk bir gercek-model kosusuyla dogrulanir. Amaci: "hangi tur hangi soruyu sormali"yi
 * bugunku davranisla ve ileride yeni motorla AYNI olcutlerle karsilastirmak.
 *
 * Bu dosya test verisidir; uretim kodu kategori adi icermez (`no-category-literals.test.ts`).
 *
 * `model`: yorumlayicinin o turdaki ciktisi (sorgu yamasi + istege bagli oneri/soru).
 * `expect.ask`: o turda sorulmasi gereken facet (`null` = sorulmamali, aranmali). Esdeger facet'ler
 *   `FACET_ALIASES` ile ayni sayilir.
 */

export type Facet = string;

export type ScenarioUser =
  | { kind: "text"; text: string }
  | { kind: "option"; facet: Facet; label: string }
  | { kind: "skip" }
  | { kind: "delegate"; facet: Facet };

export interface ScenarioModel {
  action: "search" | "clarify";
  relation?: "refine" | "new_independent" | "new_related";
  /** Bu turdan sonra niyette bilinen alanlar (kategori, marka, butce, oznitelik...). */
  intent?: {
    query: string;
    brand?: string;
    priceMax?: number;
    attributes?: Record<string, string>;
  };
  /** Modelin onerdigi ya da (clarify ise) sordugu soru. */
  question?: { facet: Facet; options: readonly string[]; importance?: number };
}

export interface ScenarioTurn {
  user: ScenarioUser;
  model: ScenarioModel;
  /** `alt`: `ask` yerine kabul edilebilir diger facet'ler (ikisi de satin alma kararina katki saglar). */
  expect: { ask: Facet | null; alt?: readonly Facet[] };
  note?: string;
}

export interface Scenario {
  id: string;
  domain: string;
  turns: readonly ScenarioTurn[];
}

/** Ayni anlama gelen facet adlari (ilk eleman kanonik). */
export const FACET_ALIASES: readonly (readonly string[])[] = [
  ["use_case", "usage", "purpose"],
  ["type", "product_type", "form_factor", "platform"],
  ["budget", "price"],
  ["style", "taste"],
  ["recipient", "who_for"],
  ["occasion", "event"],
];

export const canonicalFacet = (facet: string): string =>
  FACET_ALIASES.find((group) => group.includes(facet))?.[0] ?? facet;

const t = (text: string): ScenarioUser => ({ kind: "text", text });
const opt = (facet: Facet, label: string): ScenarioUser => ({ kind: "option", facet, label });
const q = (facet: Facet, ...options: string[]) => ({ facet, options });
/** Modelin onem tahmini (taklit): v2 semasinda model `importance` dondurur. */
const qi = (facet: Facet, importance: number, ...options: string[]) => ({
  facet,
  options,
  importance,
});

export const MULTI_TURN_SCENARIOS: readonly Scenario[] = [
  {
    id: "broad-computer-two-stage",
    domain: "computer",
    turns: [
      {
        user: t("bilgisayar"),
        model: {
          action: "search",
          intent: { query: "bilgisayar" },
          question: q("type", "Dizüstü", "Masaüstü", "All-in-one", "Fark etmez"),
        },
        expect: { ask: "type" },
      },
      {
        user: opt("type", "Dizüstü"),
        model: {
          action: "search",
          relation: "refine",
          intent: { query: "dizüstü bilgisayar" },
          question: qi("use_case", 0.9, "Ofis", "Oyun", "Tasarım"),
        },
        expect: { ask: "use_case" },
        note: "ikinci aşama: tür belli, amaç hâlâ belirsiz",
      },
      {
        user: opt("use_case", "Oyun"),
        model: {
          action: "search",
          relation: "refine",
          intent: { query: "oyun dizüstü bilgisayar", attributes: { use: "oyun" } },
        },
        expect: { ask: null },
        note: "tür ve amaç belli; 2 ardışık soru sınırı dolu (0262): bütçe sonuç sayfasında daraltılır",
      },
    ],
  },
  {
    id: "broad-phone-brand-then-budget",
    domain: "phone",
    turns: [
      {
        user: t("telefon"),
        model: {
          action: "search",
          intent: { query: "telefon" },
          question: qi("type", 0.9, "iPhone", "Android", "Fark etmez"),
        },
        expect: { ask: "type" },
      },
      {
        user: opt("type", "Android"),
        model: { action: "search", relation: "refine", intent: { query: "android telefon" } },
        expect: { ask: "budget" },
      },
      {
        user: opt("budget", "20.000 - 35.000 TL"),
        model: {
          action: "search",
          relation: "refine",
          intent: { query: "android telefon", priceMax: 35000 },
        },
        expect: { ask: null },
      },
    ],
  },
  {
    id: "very-broad-kitchen",
    domain: "kitchen",
    turns: [
      {
        user: t("mutfak"),
        model: {
          action: "clarify",
          question: q(
            "type",
            "Küçük ev aletleri",
            "Pişirme gereçleri",
            "Mutfak robotu ve mikser",
            "Aksesuarlar",
            "Diğer",
          ),
        },
        expect: { ask: "type" },
      },
      {
        user: opt("type", "Küçük ev aletleri"),
        model: {
          action: "search",
          relation: "refine",
          intent: { query: "küçük mutfak aletleri" },
          question: qi("type", 0.9, "Kahve makinesi", "Airfryer", "Blender"),
        },
        expect: { ask: "type" },
        note: "hâlâ ürün türü belli değil: ikinci tür sorusu anlamlı",
      },
      {
        user: opt("type", "Airfryer"),
        model: { action: "search", relation: "refine", intent: { query: "airfryer" } },
        expect: { ask: null, alt: ["budget"] },
        note: "tür netleşti; fiyat sorusu isteğe bağlı katkı sağlar",
      },
    ],
  },
  {
    id: "exact-model-no-question",
    domain: "phone",
    turns: [
      {
        user: t("iphone 15 pro max 256 gb"),
        model: {
          action: "search",
          intent: { query: "iphone 15 pro max 256 gb", brand: "apple" },
          question: q("use_case", "Fotoğraf", "Oyun"),
        },
        expect: { ask: null },
      },
    ],
  },
  {
    id: "specific-brand-attribute",
    domain: "fashion",
    turns: [
      {
        user: t("nike siyah koşu ayakkabısı 42 numara"),
        model: {
          action: "search",
          intent: { query: "nike koşu ayakkabısı", brand: "nike", attributes: { size: "42" } },
          question: q("style", "Yol", "Patika"),
        },
        expect: { ask: null },
      },
    ],
  },
  {
    id: "gift-need-recipient-occasion",
    domain: "gift",
    turns: [
      {
        user: t("hediye arıyorum"),
        model: {
          action: "clarify",
          question: q("recipient", "Annem", "Sevgilim", "Arkadaşım", "Çocuk"),
        },
        expect: { ask: "recipient" },
      },
      {
        user: opt("recipient", "Annem"),
        model: {
          action: "clarify",
          question: q("occasion", "Doğum günü", "Anneler günü", "Yeni ev"),
        },
        expect: { ask: "occasion" },
      },
      {
        user: opt("occasion", "Doğum günü"),
        model: {
          action: "search",
          relation: "refine",
          intent: { query: "anne doğum günü hediyesi" },
        },
        expect: { ask: null },
        note: "alıcı ve vesile belli; 2 ardışık soru sınırı dolu: bütçe sonuç sayfasında daraltılır",
      },
    ],
  },
  {
    id: "skip-budget-not-repeated",
    domain: "furniture",
    turns: [
      {
        user: t("koltuk"),
        model: {
          action: "search",
          intent: { query: "koltuk" },
          question: q("style", "Modern", "Klasik", "Skandinav"),
        },
        expect: { ask: "style" },
      },
      {
        user: { kind: "skip" },
        model: { action: "search", relation: "refine", intent: { query: "koltuk" } },
        expect: { ask: null, alt: ["budget"] },
        note: "kullanıcı bir soruyu atladı: başka soru ancak yüksek değerliyse sorulur",
      },
      {
        user: t("daha ucuz olanlar"),
        model: {
          action: "search",
          relation: "refine",
          intent: { query: "koltuk" },
          question: q("budget", "Düşük", "Orta"),
        },
        expect: { ask: null },
        note: "atlanan facet konu boyunca tekrar sorulmaz",
      },
    ],
  },
  {
    id: "delegate-choice-go-research",
    domain: "computer",
    turns: [
      {
        user: t("laptop öner"),
        model: {
          action: "search",
          intent: { query: "laptop" },
          question: q("use_case", "Ofis", "Oyun", "Tasarım"),
        },
        expect: { ask: "use_case" },
      },
      {
        user: { kind: "delegate", facet: "use_case" },
        model: {
          action: "search",
          relation: "refine",
          intent: { query: "laptop" },
          question: q("use_case", "Ofis", "Oyun"),
        },
        expect: { ask: null },
        note: "kullanıcı seçimi AI'a bıraktı: tekrar sorma",
      },
    ],
  },
  {
    id: "budget-given-only-use-case-missing",
    domain: "computer",
    turns: [
      {
        user: t("30 bin tl altı laptop"),
        model: {
          action: "search",
          intent: { query: "laptop", priceMax: 30000 },
          question: q("use_case", "Ofis", "Oyun", "Tasarım"),
        },
        expect: { ask: null, alt: ["use_case"] },
        note: "bütçe ve tür belli, 5 kelimelik belirgin sorgu: amaç sorusu isteğe bağlı (politika kelime sayısı sürtünmesi)",
      },
    ],
  },
  {
    id: "perfume-known-family",
    domain: "perfume",
    turns: [
      {
        user: t("odunsu erkek parfümü"),
        model: {
          action: "search",
          intent: { query: "odunsu erkek parfümü" },
          question: q("occasion", "Günlük", "Özel gün"),
        },
        expect: { ask: null },
        note: "koku ailesi ve cinsiyet belli: belirgin sorgu",
      },
    ],
  },
  {
    id: "perfume-broad",
    domain: "perfume",
    turns: [
      {
        user: t("parfüm"),
        model: {
          action: "search",
          intent: { query: "parfüm" },
          question: q("style", "Odunsu", "Çiçeksi", "Taze", "Tatlı"),
        },
        expect: { ask: "style" },
      },
      {
        user: opt("style", "Taze"),
        model: {
          action: "search",
          relation: "refine",
          intent: { query: "taze parfüm" },
          question: qi("recipient", 0.85, "Kadın", "Erkek", "Unisex"),
        },
        expect: { ask: "recipient" },
      },
    ],
  },
  {
    id: "topic-switch-resets",
    domain: "mixed",
    turns: [
      {
        user: t("telefon"),
        model: {
          action: "search",
          intent: { query: "telefon" },
          question: qi("type", 0.9, "iPhone", "Android"),
        },
        expect: { ask: "type" },
      },
      {
        user: { kind: "skip" },
        model: { action: "search", relation: "refine", intent: { query: "telefon" } },
        expect: { ask: null },
        note: "tür atlandı; bütçe sormak yerine aranabilir (kullanıcı atlamaya yatkın)",
      },
      {
        user: t("bir de bebek arabası bakıyorum"),
        model: {
          action: "search",
          relation: "new_independent",
          intent: { query: "bebek arabası" },
          question: q("type", "Tam yatar", "Portbebe", "Çift"),
        },
        expect: { ask: "type" },
        note: "yeni konu: önceki atlama yeni konuya taşınmaz",
      },
    ],
  },
  {
    id: "no-repeat-answered-attribute",
    domain: "computer",
    turns: [
      {
        user: t("oyun için dizüstü"),
        model: {
          action: "search",
          intent: { query: "oyun dizüstü", attributes: { use: "oyun" } },
          question: q("use_case", "Oyun", "Ofis"),
        },
        expect: { ask: null, alt: ["budget"] },
        note: "amaç söylendi: amaç sorusu önerilse de sorulmamalı; bütçe isteğe bağlı katkı sağlar",
      },
    ],
  },
];
