/** Sohbet içi araştırma metinleri (karar 0273). ALL CAPS ve yasaklı sözcük yok. */
export const RESEARCH_COPY = {
  starting: "Sorunu inceliyorum.",
  stop: "Araştırmayı durdur",
  stopped: "Araştırmayı durdurdun.",
  offline: "Bağlantıda sorun var, yeniden deniyorum.",
  noVerdict: "Okuduğum kaynaklar net bir karar vermeye yetmiyor; bulduklarım aşağıda.",
  table: "Yan yana",
  otherValue: (values: string) => `Diğer değer: ${values}`,
  conflictNote:
    "Kaynaklar bazı değerlerde ayrışıyor; fark ölçüm yönteminden ya da sürümden gelebilir.",
  searched: (n: number) => `${n} arama yaptım`,
  read: (n: number) => `${n} kaynak okudum`,
  steps: (queries: number, sources: number) =>
    `Araştırma adımları · ${queries} arama, ${sources} kaynak`,
  working: "Araştırıyorum",
  criteria: (list: string) => `Bakacaklarım: ${list}`,
  sources: "Kaynaklar",
  purchase: "Satın alma seçenekleri",
  /** Karar 0348: araştırma tamamlanamadı; araştırma yapılmış gibi davranılmaz. */
  catalogInstead: "Kaynaklı araştırmayı tamamlayamadım; katalogdaki seçenekleri gösteriyorum.",
  /** Karar 0357: araştırma tamamlanamadı ama otomatik internet ürün araması sonuç verdi. */
  catalogInsteadWithWeb:
    "Kaynaklı araştırmayı tamamlayamadım; katalogdaki ve internet aramasındaki ürünleri gösteriyorum.",
  unlisted: "Bu modelleri katalogda bulamadım; aramana yakın seçenekler:",
  rest: "Araştırmanın kalanını tamamlayamadım.",
  /** `names` boşsa söz edilen modellerin tamamıdır. */
  noOffer: (names: string | null, count: number) =>
    `${names ? `${names} için` : count > 1 ? "Bu modeller için" : "Bu model için"} şu anda doğrulanmış bir satış bağlantısı bulunmuyor.`,
  overBudget: (names: string | null, count: number) =>
    `${names ? `${names} için` : count > 1 ? "Bu modeller için" : "Bu model için"} bulduğum satış seçenekleri bütçenin üzerinde.`,
  supports: (list: string) => `Dayanak: ${list}`,
  /** Gizlilik süzgeci araştırmayı durdurdu; içerik tekrarlanmaz (karar 0279). */
  privacySkipped:
    "Bu isteği kişisel veri içerebileceği için ayrıntılı araştırmaya gönderemedim. Telefon, kimlik, IBAN ya da seri numarası gibi bilgileri çıkarıp yalnızca ürün adlarıyla yeniden yazarsan bakarım.",
  failed: "Araştırmayı tamamlayamadım. İstersen sorunu yeniden yaz.",
  /** Yalnız kullanıcı koşul vermişse (bütçe, marka, özellik). */
  noModelsForConditions:
    "Koşullarına uyan bir modeli kaynaklarda bulamadım. Koşulları biraz gevşetebilirsin.",
  /** Bilinen nedenler; diğerleri genel cümleyi alır. */
  failures: {
    budget: "Bugünkü araştırma sınırı doldu; yarın yeniden deneyebilirsin.",
    no_models: "Kaynaklarda bu ürünle ilgili yeterli bir model bulamadım.",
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

/** Koşu hiç başlamadan "failed" kaydedilen nedenler (karar 0357): araştırma yapılmadı, başarısız olmadı. */
const NOT_STARTED_FAILURES = new Set(["not_configured", "expired", "budget"]);

/**
 * Metinsiz bir koşuda katalog sonuçlarının üstündeki not (karar 0357).
 * - "started": araştırma gerçekten başlayıp başarısız oldu → "tamamlayamadım" uyarısı.
 * - "budget": günlük sınır doldu (kullanıcıya söylenen sınır bilgisi; başarısızlık iddiası yok).
 * - "none": bilinçli atlandı ya da hiç başlamadı (kapalı/süresi doldu) → uyarı yok.
 */
export function researchNoteKind(run: {
  status: string;
  texts: readonly string[];
  failure: string | null;
}): "started" | "budget" | "none" {
  if (run.status !== "failed" || run.texts.length > 0) return "none";
  if (run.failure === "budget") return "budget";
  return run.failure !== null && NOT_STARTED_FAILURES.has(run.failure) ? "none" : "started";
}
