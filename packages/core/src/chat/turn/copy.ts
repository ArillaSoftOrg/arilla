/**
 * Arama turunun kullanıcıya görünen metinleri; web ve mobil AYNI metni kullanır (karar 0390).
 * Saf dosya: import yok, istemci paketine girebilir.
 */
export const SEARCH_TURN_COPY = {
  incompleteTitle: "Arama süresinde tamamlanamadı.",
  incompleteDescription:
    "Katalog taraması bu sefer bitmedi, bu yüzden ürün olmadığını söyleyemem. Biraz sonra tekrar dene ya da aramayı başka kelimelerle yaz.",
  noResultsTitle: "Bu aramayla eşleşen ürün bulamadım.",
  noResultsDescription:
    "Aşağıya renk, marka ya da bütçeni yazarsan birlikte daraltalım; bir ayrıntıyı gevşetmeyi ya da farklı kelimelerle yazmayı da deneyebilirsin.",
  resultsUnavailable: "Sonuçlar şu anda yüklenemedi. Biraz sonra tekrar dener misin?",
  comparePartnerUnknown: (option: string) =>
    `“${option}” ile neyi karşılaştıracağımı anlayamadım; diğer modeli de yazar mısın?`,
  compareOptionMissing: (option: string) =>
    `“${option}” için eşleşen ürün bulamadım, karşılaştırma yapamadım.`,
  // Karar 0346: her neden ayrı söylenir; kesilen tarama kesin "yok" diye sunulmaz.
  searchIncomplete:
    "Bu ayrıntıların hepsini taşıyan bir ürün bulamadım. Taramanın bir bölümü tamamlanmadı, bu yüzden kesin olarak yok diyemem.",
  searchTimedOut:
    "Arama süresinde tamamlanamadı. Aramanı sakladım, daha dar bir taramayla yeniden deneyebilirim.",
  searchStillRunning: "Arama hâlâ sürüyor. Bitince sonuçlar burada görünecek.",
  brandExcludeUnresolved: (brand: string) =>
    `“${brand}” markasını hariç tutamadım, katalogda bu adla bulamadım.`,
} as const;

/**
 * Yalnız kullanıcının seçtiği bir filtre gevşediyse sessiz kalmayız (karar 0074). Sorgu işleme
 * adımları (kelime çıkarma, kategori genişletme, yazım düzeltme, eş ad) gösterilmez.
 */
export function relaxationLabel(relaxation: string): string | null {
  if (relaxation === "color") return "Renk filtresini gevşettim.";
  if (relaxation === "size") return "Beden/depolama filtresini gevşettim.";
  return null;
}

/** Karşılaştırma notlarından sabit kapsam cümlesini eler; ürüne özgü uyarılar kalır. */
export function visibleCompareNotes(notes: readonly string[]): string[] {
  return notes.filter((note) => !/^İncelenen \d+ sonuç içinde, yalnızca /.test(note));
}

/** Tur olayı aşamalarının telefonda gösterilen metni (karar 0390): istemci kendi kopyasını tutmaz. */
export function turnStageLabel(stage: unknown): { label: string; done: string[] } | null {
  if (stage === "interpret") return { label: "İsteğini anlıyorum", done: [] };
  if (stage === "interpreted" || stage === "search" || stage === "searching") {
    return { label: "Katalogda arıyorum", done: ["İsteğini anladım"] };
  }
  return null;
}
