/**
 * Bir asistan mesajında neyin gösterileceği (karar 0390): web ve mobil aynı kuralı kullanır.
 * Saf dosya: import yok.
 */
interface QuestionMessage {
  seq: number;
  role: string;
  kind?: string;
  question?: unknown;
}

interface PlanRun {
  status: string;
  texts: readonly string[];
  failure: string | null;
  reply?: unknown;
}

/** Soru taşıyan arama mesajı mı (yumuşak soru)? */
export function carriesSoftQuestion(message: QuestionMessage): boolean {
  return (
    message.role === "assistant" &&
    message.kind === "search" &&
    message.question !== undefined &&
    message.question !== null
  );
}

/**
 * - `pending`: soru hâlâ bu mesajda bekliyor (mesaj konuşmanın sonu); sonuçlar gizlenir.
 * - `superseded`: soru bu mesajdan sonra cevaplandı ya da yeni mesaj geldi.
 * - `null`: yumuşak soru yok.
 */
export function softQuestionState(
  message: QuestionMessage,
  lastSeq: number,
): "pending" | "superseded" | null {
  if (!carriesSoftQuestion(message)) return null;
  return message.seq === lastSeq ? "pending" : "superseded";
}

const NOT_STARTED_FAILURES = new Set(["not_configured", "expired", "budget"]);

/**
 * Metinsiz bir koşuda katalog sonuçlarının üstündeki not (karar 0357).
 * - "started": araştırma gerçekten başlayıp başarısız oldu → "tamamlayamadım" uyarısı.
 * - "budget": günlük sınır doldu (kullanıcıya söylenen sınır bilgisi; başarısızlık iddiası yok).
 * - "none": bilinçli atlandı ya da hiç başlamadı (kapalı/süresi doldu) → uyarı yok.
 */
export function researchNoteKind(run: PlanRun): "started" | "budget" | "none" {
  if (run.status !== "failed" || run.texts.length > 0) return "none";
  if (run.failure === "budget") return "budget";
  return run.failure !== null && NOT_STARTED_FAILURES.has(run.failure) ? "none" : "started";
}

/**
 * Aramasız (yalnız cevap) bir mesajın altındaki araştırma durumu notu (karar 0413). Web ve mobil aynı kararı verir;
 * not YALNIZ sunucunun gerçekten yaptığı ya da engellediği şeyi söyler:
 * - "privacy": gizlilik süzgeci araştırmayı durdurdu (kullanıcıdan istenen bir düzeltme var);
 * - "failed": araştırma başlayıp metin üretemeden başarısız oldu;
 * - "skipped": atlandı (gerek yok / sorgu çıkmadı). BAŞARISIZLIK değildir, ama mesaj "araştırıyorum" dediği için altı
 *   boş kalmamalı: kısa, dürüst bir yönlendirme gösterilir (karar 0413, canlı gözlem 2 Ocak 2027);
 * - "none": başlamadı ya da sürüyor; not yok.
 */
export function standaloneResearchNote(run: PlanRun): "privacy" | "failed" | "skipped" | "none" {
  if (run.status === "skipped")
    return run.failure === "ineligible_question" ? "privacy" : "skipped";
  return run.status === "failed" && run.texts.length === 0 ? "failed" : "none";
}

export function planAssistantMessage(input: {
  message: QuestionMessage;
  lastSeq: number;
  /** Mesajın arama niyeti var mı. */
  searching: boolean;
  run: PlanRun | undefined;
}) {
  const { message, lastSeq, searching, run } = input;
  // Karar 0348: hiç metin yayımlanamadan başarısız olan koşuda katalog araması gösterilir.
  const catalogInstead = run?.status === "failed" && run.texts.length === 0;
  // Karar 0273/0275: araştırma mesajında eski arama bloğu çizilmez.
  const answering = run !== undefined && run.status !== "skipped" && !catalogInstead;
  const softState = softQuestionState(message, lastSeq);
  // Karar 0308: yumuşak soru beklerken sonuçlar çizilmez.
  const softPending = softState === "pending" && !run;
  const searchBlock = searching && !answering && !softPending;
  const noteKind = run ? researchNoteKind(run) : "none";
  return {
    catalogInstead,
    answering,
    softState,
    softPending,
    searchBlock,
    noteKind,
    /** Arama bloğunda giriş metninin yerine geçen not. */
    replacedIntro: searchBlock && catalogInstead && noteKind !== "none" ? noteKind : null,
    /** Karar 0355: araştırma sürerken link kartları beklenir. */
    linkVisible: run?.status !== "queued" && run?.status !== "running",
    linkResearched: (run?.texts.length ?? 0) > 0,
  };
}
