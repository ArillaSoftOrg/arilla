/** Sohbet içi araştırma (karar 0273): ortak tipler. */

export type ResearchDepth = "light" | "full";

export interface ResearchBrief {
  /** Kullanıcının sorusu (kişisel veri süzgecinden geçmiş). */
  question: string;
  /** `auto`: kapsamı (ya da araştırma gerekmediğini) plan modeli belirler. */
  depth: ResearchDepth | "auto";
  /** Deterministik taban: iki model karşılaştırması en az "full". */
  floor?: ResearchDepth;
  /** Aynı sohbetteki bir önceki araştırmanın sorusu ve kanıtı (takip soruları). */
  prior?: Evidence & { question: string };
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
  verdict: ReportSentence[];
  sections: { title: string; sentences: ReportSentence[] }[];
  unknowns: string[];
  table: {
    attribute: string;
    cells: { entity: string; value: string; claimId: string; alternatives?: string[] }[];
  }[];
  sources: Source[];
}

export type ResearchEvent =
  | { type: "plan"; criteria: string[]; entities: string[]; intro: string }
  | { type: "query"; query: string }
  | { type: "source_read"; domain: string; title: string; tier: SourceTier }
  | { type: "source_skipped"; domain: string; reason: string }
  | { type: "claims"; entity: string; count: number }
  | { type: "compare" }
  | { type: "verify"; kept: number; dropped: number }
  | { type: "done" };
