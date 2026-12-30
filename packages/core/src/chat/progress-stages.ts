/**
 * Karar 0374: sohbetteki işlem göstergesinin aşama kodları, metinleri ve önceliği. Saf dosya: sunucu ve tarayıcı
 * (ve ileride mobil) aynı listeyi kullanır. Bir aşama yalnız arkasındaki iş gerçekten koşarken yazılır.
 */
export const PROGRESS_STAGES = [
  "interpret",
  "image",
  "catalog",
  "similar",
  "web",
  "secondhand",
  "evaluate",
  "compare",
  "compose",
  "link",
] as const;
export type ProgressStage = (typeof PROGRESS_STAGES)[number];

/** Ekranda görünebilen kodlar; `catalog_web` yalnız iki iş aynı anda koşarken türetilir. */
export type ProgressView = ProgressStage | "catalog_web";

export const PROGRESS_DEFAULT_LABEL = "Düşünüyor...";

export const PROGRESS_LABELS: Readonly<Record<ProgressView, string>> = {
  interpret: PROGRESS_DEFAULT_LABEL,
  image: "Görseli analiz ediyor...",
  catalog: "Katalogda ürün arıyor...",
  similar: "Benzer ürünleri araştırıyor...",
  web: "İnternette araştırıyor...",
  catalog_web: "Katalogda ve internette arıyor...",
  secondhand: "İkinci el ilanları inceliyor...",
  evaluate: "Sonuçları değerlendiriyor...",
  compare: "Seçenekleri karşılaştırıyor...",
  compose: "Yanıtı hazırlıyor...",
  link: "Bağlantıyı inceliyor...",
};

const PRIORITY: Readonly<Record<ProgressStage, number>> = {
  interpret: 0,
  image: 1,
  catalog: 3,
  similar: 3,
  web: 4,
  secondhand: 5,
  evaluate: 6,
  compare: 6,
  compose: 7,
  link: 8,
};

/** Etkin işlerden gösterilecek TEK kod; hiçbiri yoksa `null` (varsayılan metin). */
export function pickProgressView(active: Iterable<ProgressStage>): ProgressView | null {
  const set = new Set(active);
  let best: ProgressStage | null = null;
  for (const stage of set) {
    if (best === null || PRIORITY[stage] > PRIORITY[best]) best = stage;
  }
  // Katalog ve internet birlikte koşuyorsa ikisi de söylenir (daha öncelikli bir iş yoksa).
  if (best === "web" && (set.has("catalog") || set.has("similar"))) return "catalog_web";
  return best;
}

export function isProgressView(value: unknown): value is ProgressView {
  return typeof value === "string" && Object.hasOwn(PROGRESS_LABELS, value);
}

export function progressLabelOf(view: ProgressView | null): string {
  return view === null ? PROGRESS_DEFAULT_LABEL : PROGRESS_LABELS[view];
}
