/** Sohbet içi araştırma metinleri (karar 0273). ALL CAPS ve yasaklı sözcük yok. */
export const RESEARCH_COPY = {
  starting: "Sorunu inceliyorum.",
  clarifying: "bir şeyi netleştireyim:",
  stop: "Araştırmayı durdur",
  stopped: "Araştırmayı durdurdun.",
  offline: "Bağlantıda sorun var, yeniden deniyorum.",
  researching: (intro: string) => `${intro} araştırıyorum.`,
  researched: (intro: string) => `${intro} araştırdım.`,
  noVerdict: "Okuduğum kaynaklar net bir karar vermeye yetmiyor; bulduklarım aşağıda.",
  table: "Yan yana",
  otherValue: (values: string) => `Başka kaynakta: ${values}`,
  conflictNote:
    "Kaynaklar bazı değerlerde ayrışıyor; fark ölçüm yönteminden ya da sürümden gelebilir.",
  searched: (n: number) => `${n} arama yaptım`,
  read: (n: number) => `${n} kaynak okudum`,
  steps: (queries: number, sources: number) =>
    `Araştırma adımları · ${queries} arama, ${sources} kaynak`,
  working: "Araştırıyorum",
  comparing: "Bilgileri karşılaştırıp cevabı yazıyorum",
  checking: "Cevabı kaynaklarla denetliyorum",
  criteria: (list: string) => `Bakacaklarım: ${list}`,
  unknowns: "Doğrulayamadıklarım",
  sources: "Kaynaklar",
  catalog: "Kataloğumuzda",
  notInCatalog: (entity: string) => `${entity} için kataloğumuzda tam eşleşen ürün yok.`,
  inference: "Yapay zekâ değerlendirmesi",
  inferenceLegend: "işaretli cümleler kaynaklardan çıkarılan yapay zekâ değerlendirmesidir.",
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
