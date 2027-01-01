import { IMAGE_CHAT_ERROR_COPY } from "../home-image-chat.ts";

/**
 * `/sohbet` arayuz metinleri (docs/copy.md dili: sen, sade, ALL CAPS yok;
 * "satin al", "dupe", "ucuz" gecmez). Kodda sabit; testler yasakli kelimeleri
 * ve ALL CAPS'i tarar.
 */
export const CHAT_COPY = {
  pageTitle: "Sohbet",
  threadLabel: "Sohbet geçmişi",
  userLabel: "Sen",
  attachedPhotoAlt: "Gönderdiğin fotoğraf",
  assistantLabel: "Asistan",
  guidanceLabel: "Genel bilgi",
  composerLabel: "Mesajın",
  aiNote: "Yapay zekâ hata yapabilir. Kişisel bilgi yazma.",
  composerPlaceholder: "Ne aradığını yaz ya da bir ayrıntı ekle",
  attachLabel: "Fotoğraf ekle",
  attachReplaceLabel: "Fotoğrafı değiştir",
  attachRemoveLabel: "Fotoğrafı kaldır",
  attachPreviewAlt: "Eklemek üzere seçtiğin fotoğraf",
  sendLabel: "Gönder",
  sending: "Gönderiliyor",
  thinking: "Birlikte bakalım…",
  skipLabel: "Atla",
  otherLabel: "Başka bir şey…",
  // Karar 0300: mobil netleştirme paneli, mesaj kutusu ve kopyalama.
  panelCollapse: "Seçenekleri küçült",
  panelExpand: "Seçenekleri göster",
  panelGenericHeading: "Yanıtını seç",
  composerPlaceholderShort: "Bir ayrıntı ekle…",
  composerPlaceholderAnswer: "Veya cevabını yaz…",
  scrollToBottom: "En alta dön",
  copyLabel: "Yanıtı kopyala",
  copyDone: "Kopyalandı",
  copyFailed: "Kopyalanamadı",
  otherInputLabel: "Kendi cevabını yaz",
  otherPlaceholder: "Kısaca yaz",
  otherSubmit: "Gönder",
  panelMultiHint: "Birden fazla seçebilirsin.",
  panelContinue: "Devam",
  panelOtherPlaceholder: "Başka bir cevap yaz",
  retryLabel: "Tekrar dene",
  retryLabels: {
    resend: "Yeniden gönder",
    regenerate: "Yanıtı yeniden üret",
    check: "Durumu kontrol et",
    refresh: "Yenile",
  },
  reloadResultsLabel: "Sonuçları yeniden yükle",
  startFailed: "Sohbet başlatılamadı.",
  backHomeLabel: "Ana sayfaya dön",
  searchDirectlyLabel: "Doğrudan ara",
  newChatLabel: "Yeni sohbet başlat",
  restoreSearch: "Bu aramaya dön",
  restoreSearchLabel: (query: string) => `Bu aramaya dön: ${query}`,
  restoreBusy: "Önce devam eden yanıtı bekle, sonra tekrar dene.",
  restoreRateLimited: "Çok sık denedin. Biraz sonra tekrar dener misin?",
  restoreFailed: "Aramaya dönemedim, tekrar dener misin?",
  restoreFull: "Bu sohbet doldu. Yeni sohbet başlatabilirsin.",
  actionBusy: "Önce devam eden yanıtı bekle, sonra tekrar dene.",
  actionStale: "Sonuçlar bu arada değişti. Sayfayı yenileyip tekrar dener misin?",
  actionFailed: "Bu tercihi şu an uygulayamadım, tekrar dener misin?",
  seeAll: "Tümünü gör",
  closeMatchesHeading: "Birebir eşleşme yok, en yakınlar",
  incompleteTitle: "Arama süresinde tamamlanamadı.",
  incompleteDescription:
    "Katalog taraması bu sefer bitmedi, bu yüzden ürün olmadığını söyleyemem. Biraz sonra tekrar dene ya da aramayı başka kelimelerle yaz.",
  noResultsTitle: "Bu aramayla eşleşen ürün bulamadım.",
  noResultsInTab: "Bu sıralamada gösterecek ürün yok.",
  noResultsInTabHint: "Seçtiklerimiz sekmesinde bu aramanın sonuçları var.",
  noResultsInTabHintV2: "Seçtiklerimiz sekmesinde bu aramanın sonuçları var.",
  noResultsDescription:
    "Aşağıya renk, marka ya da bütçeni yazarsan birlikte daraltalım; bir ayrıntıyı gevşetmeyi ya da farklı kelimelerle yazmayı da deneyebilirsin.",
  resultsUnavailable: "Sonuçlar şu anda yüklenemedi. Biraz sonra tekrar dener misin?",
  skippedAnswer: "Atladım",
  feedbackQuestion: "Bu yardımcı oldu mu?",
  feedbackYes: "Evet, yardımcı oldu",
  feedbackNo: "Hayır, yardımcı olmadı",
  resultsFeedbackQuestion: "Bu ürünler ihtiyacına uygun mu?",
  explainFeedbackQuestion: "Bu değerlendirme yardımcı oldu mu?",
  explainLike: "Beğendim",
  explainDislike: "Beğenmedim",
  explainReasonLabel: "Beğenmeme nedeni",
  explainReasonInaccurate: "Yanlış bilgi",
  explainReasonUnclear: "Anlaşılmadı",
  explainReasonIrrelevant: "Alakasız",
  explainReasonOther: "Diğer",
  feedbackThanks: "Teşekkürler, not aldım.",
  feedbackFailed: "Kaydedemedim, tekrar dener misin?",
  feedbackRateLimited: "Çok sık oy verdin. Biraz sonra tekrar dener misin?",
  feedbackDialogTitle: "Bu yanıtı nasıl iyileştirebiliriz?",
  feedbackReasonLabel: "Sorun nedeni",
  feedbackReasonPlaceholder: "Bir neden seç (isteğe bağlı)",
  feedbackReasons: {
    not_found: "Aradığım ürünleri bulamadı",
    irrelevant: "Alakasız ürünler önerdi",
    misunderstood: "İsteğimi yanlış anladı",
    wrong_info: "Yanlış bilgi verdi",
    wrong_price_or_product: "Fiyat veya ürün bilgisi hatalı",
    slow: "Yanıt çok yavaştı",
    other: "Diğer",
  },
  feedbackCommentLabel: "Ayrıntı ekle (isteğe bağlı)",
  feedbackCommentPlaceholder: "Ne yanlıştı ya da ne eksikti?",
  feedbackCommentHint: "Kişisel bilgi yazma. En fazla 500 karakter.",
  feedbackCancel: "İptal",
  feedbackSubmit: "Gönder",
  feedbackSubmitting: "Gönderiliyor",
  tabsLabel: "Sonuç sıralaması",
  tabSelected: "Seçtiklerimiz",
  tabDeals: "En İyi Fırsatlar",
  tabMatches: "En İyi Eşleşmeler",
  tabSelectedV2: "Seçtiklerimiz",
  tabLowestPrice: "En İyi Fırsatlar",
  tabBestMatch: "En İyi Eşleşmeler",
  tabMatchesUnavailable: "Bu arama için kullanılamıyor",
  resultsLoading: "Seçenekler yükleniyor…",
  resultsRegion: "Sonuçlar",
  summary: (products: number) => `${products.toLocaleString("tr-TR")} ürün bulundu`,
  newReply: "Yeni yanıt ↓",
  priceMissing: "Fiyat bilgisi yok",
  /** Karar 0282: rozet yalnızca veri kaynağının doğrulandığını söyler; kalite garantisi değildir. */
  sellerVerified: "Doğrulanmış veri kaynağı",
  sellerVerifiedHelp:
    "Bu bilgi, doğrulanmış bir veri kaynağından geliyor. Ürün ya da satıcı kalitesi için güvence anlamına gelmez.",
  answerProducts: "Cevabın dayandığı ürünler",
  // Görsel karşılaştırma (karar 0268, CHAT_COMPARE_SAFE).
  compareLabel: "Karşılaştırma",
  compareGap: (amount: string, percent: number) =>
    `Fiyat farkı: ${amount} (yüksek fiyata göre %${percent})`,
  compareSamePrice: "Fiyatlar aynı",
  compareGapUnknown: "Fiyat farkı hesaplanamadı; en az bir ürünün fiyatı yok.",
  compareApproximate: "kurla çevrilmiş yaklaşık tutar",
  compareStartingPrices: "başlangıç fiyatlarına göre",
  compareGapCondition:
    "Ürün durumları farklı olduğu için fiyat farkı hesaplanmadı; fiyatlar doğrudan kıyaslanamaz.",
  compareUnknown: "Belirtilmemiş",
  compareNoDistinct: "Ayırt edici değer yok",
  compareOpen: "Ayrıntılı karşılaştır",
  comparePartnerUnknown: (option: string) =>
    `“${option}” ile neyi karşılaştıracağımı anlayamadım; diğer modeli de yazar mısın?`,
  compareOptionMissing: (option: string) =>
    `“${option}” için eşleşen ürün bulamadım, karşılaştırma yapamadım.`,
  alternativesLabel: "Benzer seçenekler",
  commentaryLabel: "Değerlendirme",
  // Plan F3 (karar 0246): takip önerileri listesinin erişilebilir adı.
  followUpsLabel: "Sonraki adımlar",
  // Karar 0302: sonuçlar üzerindeki kanıtlı danışman değerlendirmesi.
  analysisLabel: "Asistanın değerlendirmesi",
  reasonMore: "Devamı",
  reasonLess: "Daha az",
  priceAtAnalysis: (price: string) => `Değerlendirme yazıldığında: ${price}`,
  advisorPicksLabel: "Öne çıkanlar",
  advisorNotesLabel: "Farklar ve fiyat",
  advisorAdviceLabel: "Karar verirken",
  advisorFollowUpsLabel: "Devam önerileri",
  advisorOpenProduct: "Ürünü aç",
  // Plan F5 (karar 0247): tur akışında niyet çıkarıldıktan sonraki aşama.
  stageSearching: "Aradığını anladım, katalogda arıyorum…",
  // Karar 0251: süreye bağlı bekleme adımları (sunucu ilerlemesi değil).
  thinkingSteps: [{ afterMs: 10000, label: "Biraz uzun sürüyor, hâlâ üzerinde çalışıyorum…" }],
  resultsSteps: [{ afterMs: 9000, label: "Arama biraz uzun sürüyor…" }] as {
    afterMs: number;
    label: string;
  }[],
  summaryLabel: "Sonuç özeti",
  revealMore: (count: number) => `Tüm ${count.toLocaleString("tr-TR")} sonucu gör`,
  revealLess: "Daha az göster",
  compactCaption: (count: number) => `Tüm ${count.toLocaleString("tr-TR")} ürünü görüntüle`,
  compactExpandLabel: (count: number) =>
    `${count.toLocaleString("tr-TR")} ürünün tüm sonuçlarını görüntüle`,
  compactCollapse: "Sonuçları küçült",
  seeAllCount: (count: number) => `Tüm ${count.toLocaleString("tr-TR")} sonucu görüntüle`,
  // Karar 0346: her neden ayrı söylenir; kesilen tarama kesin "yok" diye sunulmaz.
  searchIncomplete:
    "Bu ayrıntıların hepsini taşıyan bir ürün bulamadım. Taramanın bir bölümü tamamlanmadı, bu yüzden kesin olarak yok diyemem.",
  searchTimedOut:
    "Arama süresinde tamamlanamadı. Aramanı sakladım, daha dar bir taramayla yeniden deneyebilirim.",
  searchStillRunning: "Arama hâlâ sürüyor. Bitince sonuçlar burada görünecek.",
  webResultsNotKept:
    "İnternetten gelen sonuçları saklamıyorum, bu yüzden sayfa yenilenince burada görünmezler.",
  searchRetryExhausted: "Bir ayrıntıyı değiştirip yazarsan yeniden ararım.",
  searchRetrying: "Yeniden arıyorum",
  searchRetryFailed: "Yeniden arama başlatılamadı. Biraz sonra dener misin?",
  relaxedLabel: "Aramada yaptığım değişiklikler",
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

export type ChatErrorKind =
  | "provider"
  | "network"
  | "busy"
  | "rate_limited"
  | "conversation_full"
  | "invalid_option"
  | "invalid_input"
  | "image_limit"
  | "consent_required"
  | "invalid_type"
  | "too_large"
  | "unprocessable"
  | "send_failed"
  | "unavailable"
  | "not_found";

export interface ChatErrorCopy {
  message: string;
  /** `Tekrar dene` düğmesi anlamlı mı. */
  retry: boolean;
  /** `Doğrudan ara` bağlantısı (yapay zekasız arama) gösterilsin mi. */
  searchDirectly: boolean;
  /** `Yeni sohbet` bağlantısı gösterilsin mi. */
  newChat: boolean;
}

export const CHAT_ERROR_COPY: Record<ChatErrorKind, ChatErrorCopy> = {
  provider: {
    message: "Şu anda yanıt veremedim. Tekrar deneyebilir ya da aramayı doğrudan yapabilirsin.",
    retry: true,
    searchDirectly: true,
    newChat: false,
  },
  network: {
    message: "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dener misin?",
    retry: true,
    searchDirectly: false,
    newChat: false,
  },
  busy: {
    message: "Önceki mesajın hâlâ işleniyor. Birkaç saniye sonra tekrar dene.",
    retry: true,
    searchDirectly: false,
    newChat: false,
  },
  // Saat/gun/hafta/ay sohbet mesaji sinirlarindan biri doldu (quota/policy.ts).
  rate_limited: {
    message:
      "Şimdilik sohbet mesajı sınırına ulaştın. Aramayı doğrudan yapabilirsin; sınırın yenilenince sohbete devam edebilirsin.",
    retry: false,
    searchDirectly: true,
    newChat: false,
  },
  conversation_full: {
    message: "Bu sohbet doldu. Yeni bir sohbet başlatıp devam edebilirsin.",
    retry: false,
    searchDirectly: false,
    newChat: true,
  },
  invalid_option: {
    message: "Bu seçenek artık geçerli değil. Sayfayı yenileyip tekrar dene.",
    retry: true,
    searchDirectly: false,
    newChat: false,
  },
  invalid_input: {
    message: "Mesajını gönderemedim. Başka bir şekilde yazıp tekrar dener misin?",
    retry: false,
    searchDirectly: false,
    newChat: false,
  },
  // Karar 0091: gorselli mesaj hatalari sohbette kalir; mesaj ve gorsel kutuda korunur, kullanici
  // duzeltip yeniden gonderir (ayni istek anahtariyla sunucu bir kez kabul eder).
  image_limit: {
    message: IMAGE_CHAT_ERROR_COPY.image_limit,
    retry: false,
    searchDirectly: false,
    newChat: true,
  },
  consent_required: {
    message: IMAGE_CHAT_ERROR_COPY.consent_required,
    retry: false,
    searchDirectly: false,
    newChat: false,
  },
  invalid_type: {
    message: IMAGE_CHAT_ERROR_COPY.invalid_type,
    retry: false,
    searchDirectly: false,
    newChat: false,
  },
  too_large: {
    message: IMAGE_CHAT_ERROR_COPY.too_large,
    retry: false,
    searchDirectly: false,
    newChat: false,
  },
  unprocessable: {
    message: IMAGE_CHAT_ERROR_COPY.unprocessable,
    retry: false,
    searchDirectly: false,
    newChat: false,
  },
  send_failed: {
    message: "Mesajını gönderemedim. Mesajın ve fotoğrafın duruyor, tekrar gönderebilirsin.",
    retry: true,
    searchDirectly: false,
    newChat: false,
  },
  unavailable: {
    message: "Sohbet şu anda kullanılamıyor. Aramayı doğrudan yapabilirsin.",
    retry: false,
    searchDirectly: true,
    newChat: false,
  },
  not_found: {
    message: "Bu sohbete ulaşamadım. Yeni bir sohbet başlatabilirsin.",
    retry: false,
    searchDirectly: false,
    newChat: true,
  },
};

/** Sunucu eyleminin sabit durum kodunu arayüz hatasına çevirir; başarı için null. */
export function errorKindForStatus(status: string): ChatErrorKind | null {
  switch (status) {
    case "queued":
    case "duplicate":
    case "answered":
    case "idle":
      return null;
    case "provider_error":
      return "provider";
    case "busy":
    case "rate_limited":
    case "conversation_full":
    case "invalid_option":
    case "invalid_input":
    case "image_limit":
    case "consent_required":
    case "invalid_type":
    case "too_large":
    case "unprocessable":
    case "unavailable":
    case "not_found":
      return status;
    // Oturum bitti: ayrinti `PublicError` ile gelir, eski metin yedektir.
    case "session_expired":
      return "unavailable";
    case "error":
      return "send_failed";
    default:
      return "provider";
  }
}

/** Sohbette ürün bağlantısı sonuçları (karar 0090); docs/copy.md "Sohbette link araması". */
export const CHAT_LINK_COPY = {
  pendingTitle: "Bağlantıdaki ürüne bakıyorum…",
  pendingDescription: "Ürün bilgilerini okuyup kataloğumuzda benzerlerini arıyorum.",
  waitTimedOut: "İnceleme beklenenden uzun sürüyor. Sayfayı yenileyerek tekrar bakabilirsin.",
  reloadLabel: "Sayfayı yenile",
  resultsRegion: "Bağlantıdaki ürüne göre sonuçlar",
  sourceLabel: "İncelediğin ürün",
  sourceNote: "Bu ürün başka bir sitede. Aşağıdakiler ManiCepte kataloğundan.",
  sourceOpen: "Mağazada aç",
  sameTitle: "Aynı ürün",
  sameEvidence: {
    url: "Gönderdiğin mağaza ilanı katalogda var",
    gtin: "Barkod eşleşmesiyle bulundu",
    mpn: "Marka ve üretici kodu eşleşmesiyle bulundu",
  },
  similarTitle: "Benzer ürünler",
  variantTitle: "Farklı seçenekler",
  fromUrlNote: (site: string) =>
    `${site} sayfasını okuyamadım. Aşağıdakiler bağlantı adresindeki ürün adına göre ManiCepte kataloğundan; fiyat ve özellikleri mağaza sayfasıyla karşılaştır.`,
  researchedFromUrlNote:
    "Sayfayı okuyamadım; yukarıdaki cevabı bağlantı adresindeki ürün adından araştırdım.",
  textOnlyNote: "Ürün görseli kullanılamadı, ürün adına ve markasına göre aradım.",
  preferencesLabel: "Tercihlerin",
  unappliedLead: "Şu tercihi uygulayamadım, katalog verisi yetersiz:",
  unappliedLeadMany: "Şu tercihleri uygulayamadım, katalog verisi yetersiz:",
  droppedByPreferences: (count: number) =>
    `Tercihlerine uymayan ${count.toLocaleString("tr-TR")} ürünü eledim.`,
  preferenceKeys: {
    price: "fiyat aralığı",
    color: "renk",
    style: "stil",
    sort: "sıralama",
  },
} as const;

/** `LinkPreferenceOutcome.unapplied` anahtarı -> kullanıcı diline çevrilmiş ad; bilinmeyen anahtar atlanır. */
export function unappliedPreferenceLabel(key: string): string | null {
  const labels: Record<string, string> = CHAT_LINK_COPY.preferenceKeys;
  return labels[key] ?? null;
}
