import type { Timeline, TimelineStep } from "@arilla/core/research-timeline";

/** Sohbet içi araştırma metinleri (karar 0273). ALL CAPS ve yasaklı sözcük yok. */
export const RESEARCH_COPY = {
  starting: "Sorunu inceliyorum.",
  clarifying: "bir şeyi netleştireyim:",
  stop: "Araştırmayı durdur",
  stopped: "Araştırmayı durdurdun.",
  offline: "Bağlantıda sorun var, yeniden deniyorum.",
  researching: (intro: string) => `${intro} araştırıyorum.`,
  researched: (intro: string) => `${intro} araştırdım.`,
  verdict: "Kısa cevabım",
  noVerdict: "Okuduğum kaynaklar net bir karar vermeye yetmiyor; bulduklarım aşağıda.",
  table: "Yan yana",
  unknowns: "Doğrulayamadıklarım",
  sources: "Kaynaklar",
  catalog: "Kataloğumuzda",
  notInCatalog: (entity: string) => `${entity} için kataloğumuzda tam eşleşen ürün yok.`,
  inference: "Yapay zekâ değerlendirmesi",
  note: "Teknik bilgiler yukarıdaki kaynaklardan alındı; fiyatlar yalnız kataloğumuzdandır.",
  budget: "Bugünkü araştırma sınırı doldu. Katalog sonuçları aşağıda.",
  failed: "Araştırmayı tamamlayamadım. Katalog sonuçları aşağıda.",
  tier: {
    manufacturer: "Üretici",
    review: "Bağımsız inceleme",
    community: "Kullanıcı deneyimi",
    retailer: "Mağaza",
    other: "Diğer kaynak",
  },
} as const;

/** Ada hitap sunucuda eklenir; ad yoksa cümle büyük harfle başlar. */
export function addressed(name: string | null, sentence: string): string {
  if (name) return `${name}, ${sentence}`;
  return sentence.charAt(0).toLocaleUpperCase("tr") + sentence.slice(1);
}

export interface ResearchEventView {
  seq: number;
  kind: string;
  payload: Record<string, unknown>;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

function label(event: ResearchEventView): string | null {
  const p = event.payload;
  switch (event.kind) {
    case "plan": {
      const criteria = Array.isArray(p.criteria) ? p.criteria.join(", ") : "";
      return criteria ? `Bakacaklarım: ${criteria}` : "Araştırma planı hazır";
    }
    case "query":
      return `Arama: ${text(p.query)}`;
    case "source_read": {
      const tier = RESEARCH_COPY.tier[p.tier as keyof typeof RESEARCH_COPY.tier];
      return `Okundu: ${text(p.domain)}${tier ? ` (${tier})` : ""}`;
    }
    case "claims":
      return `${text(p.entity)}: ${Number(p.count)} bilgi doğrulandı`;
    case "compare":
      return "Bilgileri karşılaştırıyorum";
    case "verify":
      return `${Number(p.kept)} cümle doğrulandı, ${Number(p.dropped)} cümle elendi`;
    default:
      return null;
  }
}

/** Yalnız gerçekleşen olaylar; son adım koşu sürerken "aktif". */
export function researchTimeline(events: readonly ResearchEventView[]): Timeline {
  const steps: TimelineStep[] = events.flatMap((event) => {
    const line = label(event);
    return line
      ? [{ key: `r${event.seq}`, state: "done" as const, label: line, seq: event.seq }]
      : [];
  });
  const last = steps.at(-1);
  if (last) last.state = "active";
  return { steps, status: "running", resultCount: null, outcome: null };
}
