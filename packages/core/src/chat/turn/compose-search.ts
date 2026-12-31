/**
 * Bir arama turunun bütün kararları (karar 0390): kaynaklar, sıra, notlar, boş/kesilmiş sonuç,
 * değerlendirme, karşılaştırma ve takip önerileri. Web ve mobil AYNI sonucu yalnız çizer.
 * Yeni bir arama davranışı buraya yazılır, istemciye değil.
 */
import type { Database } from "@arilla/db";
import { readTurnSignals, runExternalShadow } from "../../external-discovery/shadow.ts";
import type { AdvisorView } from "../advisor/validate.ts";
import { reorderByPicks } from "../analysis.ts";
import { loadIntentFacetProfile } from "../clarify-gate.ts";
import { comparisonOptions } from "../compare-routing.ts";
import { buildComparisonView, type ChatComparisonView } from "../compare-view.ts";
import { isChatTurnV3Enabled } from "../config.ts";
import type { SearchIntent } from "../contract.ts";
import { buildFollowUps, type FollowUp, isChatFollowUpsEnabled } from "../follow-ups.ts";
import { type AutoLivePayload, ensureAutoShopping } from "../live-auto.ts";
import { type ProgressContext, runWithProgress } from "../progress.ts";
import { planSafeComparison } from "../safe-compare.ts";
import {
  CHAT_RESULT_LIMIT,
  IntentSearchTimeoutError,
  intentSearchText,
  searchByIntent,
} from "../search-adapter.ts";
import { loadTurnSearch, TurnSearchError } from "../snapshot.ts";
import { createChatTimer, logChatTimings } from "../timing.ts";
import { resolveTurnAdvisor } from "../turn-advisor.ts";
import { type ChatViewTab, sortModeForTab } from "../view-tab.ts";
import { relaxationLabel, SEARCH_TURN_COPY, visibleCompareNotes } from "./copy.ts";

type SearchResult = Awaited<ReturnType<typeof searchByIntent>>;
type Items = SearchResult["outcome"]["items"];

export interface SearchTurnInput {
  userId: number | null;
  conversationId: string;
  /** Aramayı taşıyan asistan mesajı. */
  messageSeq: number;
  intent: SearchIntent;
  tab: ChatViewTab;
  uxV2: boolean;
  userQuery: string | null;
  earlierQueries: readonly string[];
  imageTurn: boolean;
  /** Varsayılan sekmenin canlı bloğu (arşiv değil): gölge karar, otomatik arama, gösterge. */
  live: boolean;
  /** Güncel ve cevaplanmış tur: değerlendirme başlatılır, takip önerisi üretilir. */
  current: boolean;
  /** İstek dışında tamamlanacak iş (web: `after`). */
  defer?: (job: Promise<unknown>) => void;
  /** Katalog ilk kez aranırken (web'in paralel internet araması). */
  onCompute?: (attempt: number) => void;
  /** Bu istekte Google grounding başlatıldı mı (yalnız web). */
  groundingStarted?: () => boolean;
}

export type SearchTurnFailureReason = NonNullable<
  InstanceType<typeof TurnSearchError>["reason"]
> | null;

export type SearchTurn =
  | {
      kind: "failed";
      /** `null`: beklenmeyen hata (sayfa yeniden okunur). */
      reason: SearchTurnFailureReason;
      canRetry: boolean;
      note: string;
    }
  | {
      kind: "ready";
      turnId: string | null;
      result: SearchResult;
      /** Değerlendirme ve karşılaştırmanın bağlı olduğu "Seçtiklerimiz" sonucu. */
      primary: SearchResult["outcome"];
      compared: readonly string[] | null;
      noteLines: string[];
      auto: AutoLivePayload | null;
      advisor: AdvisorView | null;
      /** Gösterilecek sıra (mobil: değerlendirmenin seçtikleri öne). */
      pickedItems: Items;
      comparison: { view: ChatComparisonView; notes: string[] } | null;
      followUps: FollowUp[];
      empty: boolean;
      /** Karar 0206: bütçeyle kesilen arama "yok" sayılmaz. */
      incomplete: boolean;
    };

/** Karar 0374: aramanın süren işleri göstergeye yazılır. */
export function searchTurnProgress(input: {
  userId: number | null;
  conversationId: string;
  messageSeq: number;
  imageTurn: boolean;
  live: boolean;
}): ProgressContext | null {
  return input.live && input.userId !== null && input.messageSeq >= 2
    ? {
        userId: input.userId,
        conversationId: input.conversationId,
        userMessageSeq: input.messageSeq - 1,
        epoch: null,
        searchStage: input.imageTurn ? "similar" : "catalog",
      }
    : null;
}

export async function composeSearchTurn(db: Database, input: SearchTurnInput): Promise<SearchTurn> {
  const { conversationId, messageSeq, intent, tab, userQuery, userId, imageTurn } = input;
  const progress = searchTurnProgress(input);
  const tracked = <T>(fn: () => T): T => (progress ? runWithProgress(progress, fn) : fn());
  const turnV3 = isChatTurnV3Enabled();
  const defaultTab = tab === "secilen";
  const sort = sortModeForTab(tab, input.uxV2);
  let result: SearchResult;
  let turnId: string | null = null;
  // Gölge karar ve otomatik arama yalnız katalog BU istekte hesaplandıysa çalışır.
  let computed = !turnV3;
  const timer = createChatTimer();
  try {
    if (turnV3) {
      const loaded = await timer.time("search", () =>
        tracked(() =>
          loadTurnSearch(
            db,
            {
              conversationId,
              assistantSeq: messageSeq,
              tab,
              intent,
              sort,
              semanticShadow: defaultTab,
            },
            input.onCompute ? { onCompute: input.onCompute } : {},
          ),
        ),
      );
      result = loaded.result;
      turnId = loaded.turnId;
      computed = loaded.computed;
    } else {
      result = await timer.time("search", () =>
        searchByIntent(db, intent, {
          pageSize: CHAT_RESULT_LIMIT,
          sort,
          comparisonMessage: userQuery,
          comparisonEarlier: input.earlierQueries,
          semanticShadow: defaultTab,
        }),
      );
    }
    logChatTimings("search", "ok", timer.finish());
  } catch (error) {
    // Yalnızca sınıf adı: hata mesajı arama metnini taşıyabilir.
    console.error("[sohbet] search failed", error instanceof Error ? error.name : "unknown");
    const failure = error instanceof TurnSearchError ? error : null;
    const note =
      failure?.reason === "incomplete"
        ? SEARCH_TURN_COPY.searchIncomplete
        : failure?.reason === "still_running"
          ? SEARCH_TURN_COPY.searchStillRunning
          : failure?.reason === "search_timeout" || error instanceof IntentSearchTimeoutError
            ? SEARCH_TURN_COPY.searchTimedOut
            : SEARCH_TURN_COPY.resultsUnavailable;
    return {
      kind: "failed",
      reason: failure?.reason ?? null,
      canRetry: failure?.canRetry ?? false,
      note,
    };
  }

  // Karar 0357 (gölge mod): yalnız sayısal log; sağlayıcı çağırmaz, sonucu değiştirmez.
  if (input.live && computed && defaultTab) {
    await runExternalShadow(
      {
        userId,
        conversationId,
        messageSeq,
        source: imageTurn ? "photo" : "text",
        intent,
        userText: userQuery,
        result,
        legacy: { grounding: input.groundingStarted?.() ?? false, shopping: false },
      },
      turnId !== null ? { readSignals: () => readTurnSignals(db, turnId as string) } : {},
    );
  }
  // Karar 0357: katalogda bulunamayan belirli ürün internette aranır; kapılar `ensureAutoShopping`'te.
  const auto =
    input.live && userId !== null
      ? await tracked(() =>
          ensureAutoShopping(db, {
            userId,
            conversationId,
            messageSeq,
            source: imageTurn ? "photo" : "text",
            intent,
            userText: userQuery,
            result,
            legacyGrounding: input.groundingStarted?.() ?? false,
            turnId,
            computed,
          }),
        )
      : null;

  const { outcome, notes, relaxed } = result;
  // Karar 0306: sekme değişse de değerlendirme turun varsayılan sonucuna bağlıdır.
  let primary = outcome;
  if (!defaultTab && turnId !== null) {
    const selected = await loadTurnSearch(db, {
      conversationId,
      assistantSeq: messageSeq,
      tab: "secilen",
      intent,
      sort: sortModeForTab("secilen", input.uxV2),
    }).catch(() => null);
    if (selected) primary = selected.result.outcome;
  }
  // Karar 0308 ek 2: sonuç yokken de genel rehberlik sürer; ürün seçimi yoktur.
  const advisor =
    userId !== null &&
    turnId !== null &&
    ((primary.mode === "results" && primary.items.length > 0) || primary.mode === "empty")
      ? await tracked(() =>
          resolveTurnAdvisor(db, {
            userId,
            imageTurn,
            conversationId,
            turnId,
            items: primary.items,
            query: userQuery ?? intentSearchText(intent),
            budget: { minTry: intent.priceMin, maxTry: intent.priceMax },
            start: input.current && defaultTab,
            modelQuery: intent.query ?? null,
            ...(input.defer ? { defer: input.defer } : {}),
          }),
        ).catch(() => null)
      : null;

  // Karar 0271: aramanın kullandığı seçenekler (karşılaştırma değilse `null`).
  const compared = comparisonOptions(userQuery, {
    query: intent.query,
    earlier: input.earlierQueries,
  });
  const noteLines = [
    ...new Set(relaxed.map((r) => relaxationLabel(r)).filter((l): l is string => l !== null)),
    ...notes.map((n) => SEARCH_TURN_COPY.brandExcludeUnresolved(n.value)),
    ...(result.compareMissing ?? []).flatMap((i) =>
      compared?.[i] ? [SEARCH_TURN_COPY.compareOptionMissing(compared[i])] : [],
    ),
    ...(compared?.length === 1
      ? [SEARCH_TURN_COPY.comparePartnerUnknown(compared[0] as string)]
      : []),
  ];
  // Karar 0268: gösterilen ürünlerden karşılaştırma; ek sorgu/model yok, sıra değişmez.
  const plan =
    primary.mode === "results" && (compared === null || compared.length >= 2)
      ? planSafeComparison(userQuery, primary.items, process.env, compared)
      : null;
  const view = plan
    ? buildComparisonView(
        plan.products.flatMap((p) => primary.items.filter((i) => i.productId === p.productId)),
        userQuery ?? "",
      )
    : null;
  const followUpsOn = input.current && defaultTab && isChatFollowUpsEnabled();
  const followUps = followUpsOn
    ? buildFollowUps(outcome.items, intent, await loadIntentFacetProfile(db, intent))
    : [];
  const empty = outcome.mode === "empty" || outcome.items.length === 0;
  return {
    kind: "ready",
    turnId,
    result,
    primary,
    compared,
    noteLines,
    auto,
    advisor,
    pickedItems: advisor
      ? reorderByPicks(
          outcome.items,
          advisor.picks.flatMap((pick) => (pick.productId === null ? [] : [pick.productId])),
        )
      : outcome.items,
    comparison: view && plan ? { view, notes: visibleCompareNotes(plan.notes) } : null,
    followUps,
    empty,
    incomplete: empty && outcome.trace.truncated && defaultTab,
  };
}
