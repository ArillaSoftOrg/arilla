/**
 * Canlı araştırma zaman çizelgesi (Live Research Experience v1). SAF fonksiyonlar: DB/ağ/model yok.
 *
 * Girdi YALNIZ mevcut `chat_turn_event` olaylarıdır (aynı olaylar SSE ve kalıcı okuma için); ikinci bir olay
 * altyapısı yoktur. Yalnız GERÇEKTEN gerçekleşen olay gösterilir: olay yoksa aşama yoktur; süre/tahmin/yapay adım yok.
 *
 * Gerçek olay -> aşama eşlemesi (kuralların tamamı `DEFAULT_RULES` tablosundadır; genişletilebilir):
 *   stage:interpreted -> understood   (niyet analizi tamamlandı)
 *   stage:searching   -> searching    (katalog araması başladı)
 *   results{count}    -> results      (count = KULLANICIYA LİSTELENEN sonuç sayısı; aday/incelenen sayı DEĞİL)
 *   clarify           -> clarify      (kullanıcıya soru soruldu)
 *   actions{count}    -> actions      (filtre/öneri seçenekleri hazır)
 *   partial_error     -> partial_error (bir aşama kısmen başarısız)
 *   done{outcome}     -> completed | no_results | failed | timeout | interrupted
 * Gelecekteki Research Planner olayları, kural eklenerek aynı yapıya bağlanır (pilot algoritma ETKİNLEŞTİRİLMEZ).
 *
 * Sağlamlık: olaylar `seq`e göre sıralanır (sıra dışı geliş), aynı `seq` ve tekrarlanan aşama tek sayılır
 * (yeniden bağlanma/yeniden oynatma), bilinmeyen olay türü yok sayılır. Aşama sırası olay geliş sırasına değil
 * kural `rank`ına bağlıdır; aktif aşama = tur bitmediyse en ileri gerçekleşmiş aşama.
 */

export interface TimelineEventInput {
  seq: number;
  kind: string;
  payload?: Record<string, unknown> | null;
}

export type StepState = "done" | "active" | "failed";

export interface TimelineStep {
  /** Kararlı anahtar: `understood`, `searching`, `results`, `clarify`, `actions`, `partial_error`, `comparison`, ... */
  key: string;
  state: StepState;
  /** Hazır metin (web araştırması adımları); yoksa anahtardan üretilir. */
  label?: string;
  /** `results`/`actions`: yalnız o olayın bildirdiği sayı. */
  count?: number;
  /** `partial_error`: hata veren aşama; son aşama için tur sonucu. */
  detail?: string;
  seq: number;
}

export type TimelineStatus = "waiting" | "running" | "completed" | "failed" | "interrupted";

export interface Timeline {
  steps: TimelineStep[];
  status: TimelineStatus;
  /** `results` olayındaki listelenen sonuç sayısı; olay yoksa `null`. */
  resultCount: number | null;
  /** `done` olayındaki tur sonucu (`ok`, `no_results`, `timeout`, ...); bitmediyse `null`. */
  outcome: string | null;
}

/** Bir olayın doğurduğu aşama tohumu. `rank` aşamaların kanonik sırasıdır. */
export interface StepSeed {
  key: string;
  rank: number;
  count?: number;
  detail?: string;
  failed?: boolean;
}

export interface TimelineRule {
  /** Olay bu kurala uymuyorsa `null`. */
  seed(event: TimelineEventInput): StepSeed | null;
}

const asString = (v: unknown): string | undefined =>
  typeof v === "string" && v.length <= 40 ? v : undefined;
const asCount = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 100_000 ? v : undefined;

export const DEFAULT_RULES: readonly TimelineRule[] = [
  {
    seed: (e) =>
      e.kind === "stage" && asString(e.payload?.stage) === "interpreted"
        ? { key: "understood", rank: 10 }
        : null,
  },
  {
    seed: (e) =>
      e.kind === "stage" && asString(e.payload?.stage) === "searching"
        ? { key: "searching", rank: 20 }
        : null,
  },
  {
    seed: (e) => {
      if (e.kind !== "results") return null;
      const count = asCount(e.payload?.count);
      return count === undefined ? null : { key: "results", rank: 30, count };
    },
  },
  { seed: (e) => (e.kind === "clarify" ? { key: "clarify", rank: 35 } : null) },
  {
    seed: (e) => {
      if (e.kind !== "actions") return null;
      const count = asCount(e.payload?.count);
      return { key: "actions", rank: 40, ...(count === undefined ? {} : { count }) };
    },
  },
  {
    seed: (e) =>
      e.kind === "partial_error"
        ? { key: "partial_error", rank: 45, failed: true, detail: asString(e.payload?.stage) }
        : null,
  },
];

/** `done` sonucundan son aşama ve genel durum. */
function terminalOf(outcome: string | undefined): {
  key: string;
  failed: boolean;
  status: TimelineStatus;
} {
  switch (outcome) {
    case "failed":
      return { key: "failed", failed: true, status: "failed" };
    case "timeout":
      return { key: "timeout", failed: true, status: "failed" };
    case "cancelled":
    case "superseded":
      return { key: "interrupted", failed: true, status: "interrupted" };
    case "no_results":
      return { key: "no_results", failed: false, status: "completed" };
    default:
      // ok | partial | clarify | answered | (sonuç yok: yapılandırılmış eylem) -> tamamlandı
      return { key: "completed", failed: false, status: "completed" };
  }
}

export function buildResearchTimeline(
  events: readonly TimelineEventInput[],
  options: { rules?: readonly TimelineRule[] } = {},
): Timeline {
  const rules = options.rules ?? DEFAULT_RULES;
  const seenSeq = new Set<number>();
  const ordered = [...events]
    .filter((e) => Number.isInteger(e.seq) && e.seq >= 0 && typeof e.kind === "string")
    .sort((a, b) => a.seq - b.seq)
    .filter((e) => {
      if (seenSeq.has(e.seq)) return false;
      seenSeq.add(e.seq);
      return true;
    });

  const byKey = new Map<string, TimelineStep & { rank: number }>();
  let doneEvent: TimelineEventInput | null = null;
  for (const e of ordered) {
    if (e.kind === "done") {
      doneEvent ??= e; // ilk done geçerli; tekrar/yeniden oynatma etkisiz
      continue;
    }
    for (const rule of rules) {
      const seed = rule.seed(e);
      if (!seed) continue;
      const prev = byKey.get(seed.key);
      // Tekrarlanan aşama tek adım: ilk seq korunur; sayı/ayrıntı en son bildirilenle güncellenir.
      byKey.set(seed.key, {
        key: seed.key,
        rank: seed.rank,
        state: seed.failed ? "failed" : "done",
        seq: prev?.seq ?? e.seq,
        ...(seed.count !== undefined
          ? { count: seed.count }
          : prev?.count !== undefined
            ? { count: prev.count }
            : {}),
        ...(seed.detail !== undefined ? { detail: seed.detail } : {}),
      });
      break;
    }
  }

  const sorted = [...byKey.values()].sort((a, b) => a.rank - b.rank || a.seq - b.seq);
  const steps: TimelineStep[] = sorted.map(({ rank: _rank, ...s }) => s);
  let status: TimelineStatus = steps.length === 0 ? "waiting" : "running";
  let outcome: string | null = null;

  if (doneEvent) {
    outcome = asString(doneEvent.payload?.outcome) ?? asString(doneEvent.payload?.route) ?? "ok";
    const t = terminalOf(asString(doneEvent.payload?.outcome));
    status = t.status;
    // Arama basladi ama `results` olayi hic gelmedi (on hesap hatasi/atlandi): "aradim" iddiasi dogrulanmamistir.
    if (!steps.some((s) => s.key === "results")) {
      const i = steps.findIndex((s) => s.key === "searching");
      if (i >= 0) steps[i] = { ...(steps[i] as TimelineStep), detail: "unconfirmed" };
    }
    const alreadyShown = steps.some((s) => s.key === t.key);
    // Tamamlanma yalnız gerçek `done` olayından gelir. Hata/kesinti/sonuçsuz son aşama olarak eklenir.
    if (!alreadyShown)
      steps.push({
        key: t.key,
        state: t.failed ? "failed" : "done",
        seq: doneEvent.seq,
        detail: outcome,
      });
  } else if (steps.length > 0) {
    // Tur bitmedi: en ileri gerçekleşmiş aşama aktif (hata aşamaları hariç), öncekiler tamam.
    let last = -1;
    steps.forEach((s, i) => {
      if (s.state !== "failed") last = i;
    });
    if (last >= 0) steps[last] = { ...(steps[last] as TimelineStep), state: "active" };
  }

  const results = steps.find((s) => s.key === "results");
  return { steps, status, resultCount: results?.count ?? null, outcome };
}

/** Yeni bir olay, mevcut olay listesine eklenir (yinelenen `seq` yok sayılır). İstemci akışı için. */
export function appendTimelineEvent(
  events: readonly TimelineEventInput[],
  event: TimelineEventInput,
): TimelineEventInput[] {
  return events.some((e) => e.seq === event.seq) ? [...events] : [...events, event];
}

/** Araştırma çizelgesi bayrağı (karar önerisi; varsayılan KAPALI). Yalnız tam "on". */
export function isChatResearchTimelineEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.CHAT_RESEARCH_TIMELINE?.trim() === "on";
}
