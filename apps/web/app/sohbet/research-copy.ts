/** Sohbet içi araştırma metinleri (karar 0273). ALL CAPS ve yasaklı sözcük yok. */
export const RESEARCH_COPY = {
  starting: "Sorunu inceliyorum.",
  stop: "Araştırmayı durdur",
  stopped: "Araştırmayı durdurdun.",
  offline: "Bağlantıda sorun var, yeniden deniyorum.",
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
  notInBudget: (entity: string) => `${entity} için bütçen içinde tam eşleşen ürün yok.`,
  inference: "Yapay zekâ değerlendirmesi",
  inferenceLegend: "işaretli cümleler kaynaklardan çıkarılan yapay zekâ değerlendirmesidir.",
  note: "Teknik bilgiler yukarıdaki kaynaklardan alındı; fiyatlar yalnız kataloğumuzdandır.",
  failed: "Araştırmayı tamamlayamadım. İstersen sorunu yeniden yaz.",
  /** Bilinen nedenler; diğerleri genel cümleyi alır. */
  failures: {
    budget: "Bugünkü araştırma sınırı doldu; yarın yeniden deneyebilirsin.",
    no_models:
      "Koşullarına uyan bir modeli kaynaklarda bulamadım. Koşulları biraz gevşetebilirsin.",
    no_sources: "Okuyabildiğim bir kaynak bulamadım. Birazdan yeniden deneyebilirsin.",
    interrupted: "Araştırma yarıda kesildi. Sorunu yeniden yazarsan baştan bakarım.",
    expired: "Araştırma hiç başlayamadı. Sorunu yeniden yazarsan bakarım.",
    not_configured: "Araştırma şu anda kapalı.",
  } as Record<string, string>,
  tier: {
    manufacturer: "Üretici",
    review: "Bağımsız inceleme",
    community: "Kullanıcı deneyimi",
    retailer: "Mağaza",
    other: "Diğer kaynak",
  },
} as const;
