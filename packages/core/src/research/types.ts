/** Sohbet içi araştırma (karar 0273): ortak tipler. */

export type ResearchDepth = "light" | "full";

/** `alternatives`: örnek ürünün benzerleri; `compare`: adı belli modeller; `evidence`: inceleme/deneyim. */
export type ResearchFocus = "alternatives" | "compare" | "evidence";

export interface ResearchBrief {
  /** Kullanıcının sorusu (kişisel veri süzgecinden geçmiş). */
  question: string;
  /** `auto`: kapsamı (ya da araştırma gerekmediğini) plan modeli belirler. */
  depth: ResearchDepth | "auto";
  /** Deterministik taban: iki model karşılaştırması en az "full". */
  floor?: ResearchDepth;
  /** Aynı sohbetteki bir önceki araştırmanın sorusu ve kanıtı (takip soruları). */
  prior?: Evidence & { question: string };
  /** Turda verilen karar ve plan (karar 0275, 0348); yoksa motor kendisi planlar. */
  directive?: Directive;
  /** Karar 0344: yazar, cevabın yanında satılan ürün gösterilip gösterilmeyeceğini de değerlendirir. */
  assessProducts?: boolean;
  /** Karar 0356: kapanış önerisi yazılmaz; ürün değerlendirmesini danışman yapar. */
  advised?: boolean;
  /** Karar 0348: araştırmanın odağı; yoksa kanıt araştırması. */
  focus?: ResearchFocus;
  /** `alternatives`: benzerleri aranan ürün. */
  reference?: string;
}

/** Kullanıcının sohbet boyunca belirttiği koşullar. Bütçe TL. */
export interface ResearchConstraints {
  category: string | null;
  brands: string[];
  budgetMin: number | null;
  budgetMax: number | null;
  requirements: string[];
}

/** Karar için sohbet bağlamı. Ad ve kimlik taşımaz. */
export interface ResearchContext {
  messages: { role: "user" | "assistant"; text: string }[];
  known?: Partial<ResearchConstraints>;
  previous?: ResearchConstraints;
  /** Katalogdan son gösterilen ürün başlıkları. */
  shown?: string[];
  /** Bu konuda art arda sorulan soru sayısı. */
  asked: number;
  /** Kullanıcı son soruyu atladı. */
  skipped?: boolean;
  /** Henüz bitmemiş araştırmanın sorusu. */
  running?: string;
}

export interface Directive {
  action: "research" | "clarify" | "search";
  clarify: string;
  /** Boş: açık uçlu soru. */
  options: string[];
  depth: ResearchDepth;
  /** Koşulları içeren, tek başına anlaşılır soru. */
  question: string;
  /** Araştırma başlarken kullanıcıya söylenen cümle. */
  reply: string;
  reuse: boolean;
  /** Yönlendiricinin kısa teknik gerekçesi (karar kaydı; kullanıcıya gösterilmez). */
  reason?: string;
  /** Model adı verilmedi: adaylar aramayla bulunur. */
  discover: boolean;
  constraints: ResearchConstraints;
  plan: ResearchPlan;
}

export interface Evidence {
  entities: string[];
  claims: Claim[];
  sources: Source[];
}

export interface ResearchPlan {
  goal: string;
  /** Karar ölçütleri, önem sırasıyla ("kamera", "kalıcılık"). */
  criteria: string[];
  /** Adı geçen ya da değerlendirilecek ürün/modeller. */
  entities: string[];
  queries: string[];
  /** "… araştırıyorum" cümlesinin nesnesi; ad ve hitap içermez. */
  intro: string;
  aliases: Record<string, string[]>;
  /** Karar 0348: ürün adı → katalogdaki karşılıkları (kimlik); fiyat gösterimde okunur. */
  products?: Record<string, number[]>;
}

export type SourceTier = "manufacturer" | "review" | "community" | "retailer" | "other";

export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
  date: string | null;
}

export interface Source extends SearchHit {
  id: string;
  domain: string;
  tier: SourceTier;
}

export interface Claim {
  id: string;
  sourceId: string;
  entity: string;
  /** Özellik adı, küçük harf ("batarya kapasitesi"). */
  attribute: string;
  /** Birimiyle birlikte değer ("4000 mAh"). */
  value: string;
  /** Kaynakta aynen geçen kısa alıntı. */
  quote: string;
  kind: "spec" | "opinion";
  /** Bilginin yanıtladığı plan ölçütünün sırası; hiçbiri değilse yok ya da -1. */
  criterion?: number;
}

export interface ReportSentence {
  text: string;
  claimIds: string[];
  /** true: kaynakta yazmayan, kanıtlardan çıkarılan değerlendirme. */
  inference: boolean;
}

export interface ResearchReport {
  /** Kapsamlı cevabın ana başlığı; eski koşularda ve kısa cevaplarda yok. */
  title?: string;
  verdict: ReportSentence[];
  /** `sub`: alt başlık; `list`: cümleler madde madde. */
  sections: { title: string; sub?: boolean; list?: boolean; sentences: ReportSentence[] }[];
  /** Sunucunun saptadığı kapsam boşlukları (karar 0278); eski koşularda yok. Gösterilir. */
  gaps?: string[];
  /** Yazarın kendi notu; saklanır, gösterilmez (karar 0277). */
  unknowns: string[];
  table: {
    attribute: string;
    cells: { entity: string; value: string; claimId: string; alternatives?: string[] }[];
  }[];
  sources: Source[];
  /**
   * Karar 0344: araştırma bittikten sonra, eldeki kanıta ve soruya göre verilen bağımsız karar. `false` ise katalogda
   * ürün aranmaz. Yoksa (eski koşular, bayrak kapalı) eskisi gibi aranır.
   */
  showProducts?: boolean;
  /** Karar 0348: araştırma tamamlanamadan bitti; yayımlanan bölümler geçerlidir. */
  partial?: boolean;
}

export type ResearchEvent =
  | {
      type: "plan";
      criteria: string[];
      entities: string[];
      intro: string;
      products?: Record<string, number[]>;
    }
  /** Karar 0348: denetimden geçmiş cevap bölümü; sırayla eklenir, değişmez. */
  | { type: "text"; text: string }
  | { type: "query"; query: string }
  | { type: "source_read"; domain: string; title: string; tier: SourceTier }
  | { type: "source_skipped"; domain: string; reason: string }
  | { type: "claims"; entity: string; count: number }
  | { type: "done" };
