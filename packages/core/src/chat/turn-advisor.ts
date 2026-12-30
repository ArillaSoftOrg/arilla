/**
 * Arama turunun değerlendirmesi (karar 0356): web sayfası ve mobil akış AYNI yolu kullanır. Saklanan
 * sonuç varsa okunur; yoksa güncel serbest metin turunda bir kez koşulur. Süre dolarsa ya da hata olursa
 * `null`: liste değerlendirmesiz gösterilir.
 */
import type { Database } from "@arilla/db";
import type { SearchResultItem } from "../search/result-types.ts";
import { advisorItemsOf } from "./advise-shown.ts";
import type { AdvisorView } from "./advisor/validate.ts";
import {
  isChatAdvisorEnabled,
  loadEarlierGuidance,
  planAdvisor,
  readSnapshotAnalysisForUser,
  runSnapshotAnalysis,
} from "./analysis.ts";
import { loadTurn } from "./turn-store.ts";

const POLL_MS = 500;
/** Danışman tek denemede 8 sn ile sınırlıdır; bu süre dolarsa değerlendirme sonradan eklenmez. */
const WAIT_MS = 9_000;

export async function resolveTurnAdvisor(
  db: Database,
  input: {
    userId: number;
    conversationId: string;
    turnId: string;
    items: readonly SearchResultItem[];
    query: string;
    /** Aramanın metni: tam model araması buradan anlaşılır. */
    modelQuery: string | null;
    /** Arama niyetindeki açık bütçe (TL): danışmanın hesaplanan iddiaları kullanır. */
    budget: { minTry: number | null; maxTry: number | null } | null;
    start: boolean;
    imageTurn: boolean;
    /** İstek bitse de değerlendirmenin tamamlanıp kaydedilmesi için (`after`). */
    defer?: (job: Promise<unknown>) => void;
  },
): Promise<AdvisorView | null> {
  const { userId, conversationId, turnId } = input;
  if (!isChatAdvisorEnabled(userId)) return null;
  const read = () =>
    readSnapshotAnalysisForUser(db, { userId, conversationId, turnId }).catch(() => null);
  const stored = await read();
  if (!stored || stored.state === "failed") return null;
  if (stored.state === "ready") return stored.advisor;
  let started = false;
  if (input.start) {
    const turn = await loadTurn(db, turnId).catch(() => null);
    if (turn?.route === "free_text") {
      const items = advisorItemsOf(input.items);
      const plan = await planAdvisor(db, {
        userId,
        query: input.query,
        items,
        freeText: true,
        budget: input.budget,
        modelQuery: input.modelQuery,
      }).catch(() => null);
      if (plan?.run && !(input.imageTurn && plan.strategy?.mode === "guide")) {
        started = true;
        // Karar 0308 ek 2: kullanıcıya zaten verilen rehber (tekrar önleme).
        const earlierGuidance = await loadEarlierGuidance(db, conversationId);
        const job = runSnapshotAnalysis(db, {
          userId,
          turnId,
          query: input.query,
          items,
          freeText: true,
          plan,
          budget: input.budget,
          earlierGuidance,
          guidance: !input.imageTurn,
        }).catch((error) =>
          console.error("[sohbet] advisor failed", error instanceof Error ? error.name : "unknown"),
        );
        input.defer?.(job);
        await job;
      }
    }
  }
  if (!started && stored.state !== "computing") return null;
  for (const until = Date.now() + WAIT_MS; ; ) {
    const view = await read();
    if (view?.state === "ready") return view.advisor;
    if (view?.state !== "computing" || Date.now() > until) return null;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}
