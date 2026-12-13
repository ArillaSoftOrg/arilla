import {
  buildComparisonView,
  buildFollowUps,
  CHAT_RESULT_LIMIT,
  comparisonOptions,
  createChatTimer,
  displayTitleMap,
  type ForeignPrice,
  findAlternatives,
  IntentSearchTimeoutError,
  intentSearchText,
  isAliExpressImageVariantsEnabled,
  isChatAdvisorEnabled,
  isChatFollowUpsEnabled,
  isChatTurnV3Enabled,
  loadIntentFacetProfile,
  loadTurn,
  loadTurnSearch,
  logChatTimings,
  planAdvisor,
  planSafeComparison,
  readTurnEvents,
  runSnapshotAnalysis,
  type SearchIntent,
  searchByIntent,
} from "@arilla/core";
import { buildResearchTimeline } from "@arilla/core/research-timeline";
import { getDatabase } from "@arilla/db";
import { ProductCard, VisuallyHidden } from "@arilla/ui";
import { after } from "next/server";
import { type ReactNode, Suspense } from "react";
import { verifySession } from "../lib/dal.ts";
import { MasonryGrid } from "../lib/masonry/masonry-grid.tsx";
import { cardPriceProps, resultCountLabel } from "../lib/search/search-results.tsx";
import { WebGridItems, WebOnlyResults } from "../lib/search/web-search-section.tsx";
import { startWebSearch } from "../lib/search/web-search-start.ts";
import { ChatAnalysisBlock } from "./chat-analysis-block.tsx";
import { compactTileCount } from "./chat-compact-results.ts";
import { ChatCompactResults } from "./chat-compact-results.tsx";
import { ChatComparisonBlock } from "./chat-comparison.tsx";
import { CHAT_COPY, relaxationLabel, visibleCompareNotes } from "./chat-copy.ts";
import { ChatCopyButton } from "./chat-copy-button.tsx";
import { ExplanationFeedback } from "./chat-explanation-feedback.tsx";
import { ResultFeedback } from "./chat-feedback-client.tsx";
import { ChatFollowUps } from "./chat-follow-ups.tsx";
import type { ChatActionTarget } from "./chat-intent-controls.tsx";
import { ALTERNATIVES_MAX, ALTERNATIVES_MIN, webCardLimit } from "./chat-open.ts";
import { ChatCardActions } from "./chat-product-cards.tsx";
import { chatToolProduct } from "./chat-product-display.ts";
import { ChatResultPreview } from "./chat-result-preview.tsx";
import { ResultCount } from "./chat-result-summary.tsx";
import { araSortParam, type ChatSortKey, sortModeFor } from "./chat-sort.ts";
import { ResultTabs } from "./chat-tabs.tsx";
import { ResearchTimeline } from "./research-timeline.tsx";
import styles from "./sohbet.module.css";

interface GridItem {
  productId: number;
  slug: string;
  title: string;
  primaryImageUrl: string | null;
  minPrice: number | null;
  priceFromVariants?: boolean;
  offerCount: number;
  brandName: string | null;
  /** Karar 0129: bkz. `cardPriceProps`. */
  foreignPrice?: ForeignPrice /** Karar 0131: kaynak magaza; bkz. `cardPriceProps`. */;
  merchantName?: string | null;
}

/**
 * Sohbet kart görselinin ekrandaki genişliği (karar 0166; `sohbet.module.css`
 * `.chat` 960px (`--content-width-standard`), karar 0280: 2 sütun, 53rem ve üstünde 3; 14px boşluk,
 * gutter 16/24/32). Ölçüm: 390->172, 768->329, 848->257, 1024+->311 px. Izgara değişirse güncellenir.
 */
const CHAT_GRID_IMAGE_SIZES =
  "(min-width: 1024px) 311px, (min-width: 848px) calc((100vw - 76px) / 3), (min-width: 640px) calc((100vw - 62px) / 2), calc((100vw - 46px) / 2)";

/**
 * Kart fiyatı (`cardPriceProps`). Karar 0202 (`CHAT_UX_V2`): fiyatı olmayan ürünün kartında "—"
 * yerine "Fiyat bilgisi yok" yazar (fiyat uydurulmaz).
 */
function priceProps(item: GridItem, uxV2: boolean) {
  const props = cardPriceProps(item, { merchantOnlySource: true });
  if (uxV2 && props.minPrice === null && !props.priceLabel) {
    return { ...props, priceLabel: CHAT_COPY.priceMissing };
  }
  return props;
}

/**
 * Konuşma içi ürün kartları: arama turuyla aynı `ProductCard`, konteynere göre akan TEK ızgara.
 * `preview` (karar 0282): ilk 9 kart tamamen görünür, devamı kısmen görünür ve "Tüm N sonucu gör"
 * ile açılır; ızgara bölünmez, araya değerlendirme/aksiyon girmez.
 */
export function ChatResultGrid({
  items,
  labelledBy,
  extra,
  preview = false,
}: {
  items: readonly GridItem[];
  labelledBy: string;
  /** Aynı ızgaranın sonuna eklenen `<li>`ler (karar 0106: internet kartları). */
  extra?: ReactNode;
  /** Karar 0282 (`CHAT_UX_V2`): kompakt önizleme + genişletme. */
  preview?: boolean;
}) {
  // Karar 0167: bayrak istek başına sunucuda okunur (varsayılan kapalı).
  const aliexpressVariants = isAliExpressImageVariantsEnabled();
  const titles = displayTitleMap(items);
  const cards = items.map((item, index) => (
    <li key={item.productId} className={styles.resultItem} data-result-card="">
      <ProductCard
        href={`/urun/${item.slug}`}
        title={item.title}
        displayTitle={titles.get(item.productId)}
        brand={item.brandName}
        imageUrl={item.primaryImageUrl}
        imageLoading={index < 4 ? "eager" : "lazy"}
        imageSizes={CHAT_GRID_IMAGE_SIZES}
        aliexpressVariants={aliexpressVariants}
        smartMedia
        quiet
        action={<ChatCardActions product={chatToolProduct(item)} />}
        {...priceProps(item, preview)}
      />
    </li>
  ));
  if (preview) {
    return (
      <ChatResultPreview labelledBy={labelledBy}>
        {cards}
        {extra}
      </ChatResultPreview>
    );
  }
  return (
    <MasonryGrid variant="chat" labelledBy={labelledBy}>
      {cards}
      {extra}
    </MasonryGrid>
  );
}

const TIMELINE_CLOSE_ATTEMPTS = 6;
const TIMELINE_CLOSE_WAIT_MS = 500;

/**
 * Tamamlanmış turun araştırma çizelgesi (`CHAT_RESEARCH_TIMELINE`): aynı `chat_turn_event` kayıtları. Olay yoksa (eski
 * sohbet, olaysız tur) ya da tur bitmediyse hiçbir şey; hata sonuçları etkilemez.
 */
async function CompletedResearchTimeline({
  turnId,
  count,
}: {
  turnId: string;
  /** Sayı satırı olan sonuç bloğu: mobilde sayı ve adımlar tek açılır satırdır (karar 0300). */
  count?: { headingId: string; value: number };
}) {
  const plain = count ? <SummaryLine headingId={count.headingId} count={count.value} /> : null;
  try {
    // Yanit yazildiktan sonra `results`/`done` olaylari birkac yuz ms gecikebilir (SSE yoksa/koptuysa sayfa
    // bu aralikta yenilenir). Tur kapanmadiysa SINIRLI yeniden okuma; `Suspense` icinde, kartlari bekletmez.
    for (let attempt = 0; attempt < TIMELINE_CLOSE_ATTEMPTS; attempt++) {
      const events = await readTurnEvents(getDatabase(), turnId, 0);
      if (events.length === 0) return plain;
      const timeline = buildResearchTimeline(
        events.map((e) => ({ seq: e.eventSeq, kind: e.kind, payload: e.payload })),
      );
      if (timeline.status !== "waiting" && timeline.status !== "running") {
        // Tek çizelge. Mobilde sayı satırı özetin içindedir (karar 0300); geniş ekranda ayrı durur.
        const merged = count !== undefined && timeline.steps.length > 0;
        return (
          <>
            {merged ? <div className={styles.wideContents}>{plain}</div> : plain}
            <ResearchTimeline
              timeline={timeline}
              {...(merged
                ? { summary: <ResultCount headingId={count.headingId} initial={count.value} /> }
                : {})}
            />
          </>
        );
      }
      await new Promise((resolve) => setTimeout(resolve, TIMELINE_CLOSE_WAIT_MS));
    }
    return plain;
  } catch {
    return plain;
  }
}

/**
 * "Benzer seçenekler" şeridi (karar 0202): ilk sonucun `similarity_edge` komşuları, sayfadaki
 * ürünlerle çakışanlar çıkarılır; en az 3 gerçek alternatif yoksa HİÇBİR ŞEY çizilmez. Yatay
 * kaydırılır, ana sonuçlarla karışmaz. Hata/boş: sessizce yok (sonuçlar etkilenmez).
 */
async function AlternativesStrip({
  anchorProductId,
  shownIds,
}: {
  anchorProductId: number;
  shownIds: ReadonlySet<number>;
}) {
  let found: Awaited<ReturnType<typeof findAlternatives>> = [];
  try {
    found = await findAlternatives(getDatabase(), anchorProductId, { limit: 12 });
  } catch {
    return null;
  }
  const items = found.filter((item) => !shownIds.has(item.productId)).slice(0, ALTERNATIVES_MAX);
  if (items.length < ALTERNATIVES_MIN) return null;
  const aliexpressVariants = isAliExpressImageVariantsEnabled();
  const titles = displayTitleMap(items);
  return (
    <section className={styles.altSection} aria-label={CHAT_COPY.alternativesLabel}>
      <h4 className={styles.altHeading}>{CHAT_COPY.alternativesLabel}</h4>
      {/* biome-ignore lint/a11y/noRedundantRoles: list-style: none WebKit/VoiceOver'da liste rolünü düşürür. */}
      <ul className={styles.altStrip} role="list">
        {items.map((item) => (
          <li key={item.productId} className={styles.altItem}>
            <ProductCard
              href={`/urun/${item.slug}`}
              title={item.title}
              displayTitle={titles.get(item.productId)}
              brand={item.brandName}
              imageUrl={item.primaryImageUrl}
              imageLoading="lazy"
              imageSizes="152px"
              aliexpressVariants={aliexpressVariants}
              quiet
              {...cardPriceProps(item, { merchantOnlySource: true })}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Sonuç özeti (karar 0200, 0274, 0300): "9 ürün"; sayı gerçekten gösterilen kartlardan. */
function SummaryLine({ headingId, count }: { headingId: string; count: number }) {
  return (
    <p className={styles.summary} role="status" aria-label={CHAT_COPY.summaryLabel}>
      <ResultCount headingId={headingId} initial={count} />
    </p>
  );
}

/** Tüm sonuçlar arama turunda (`/sohbet?q=`, karar 0176): niyetin metinsel hâli + fiyat kalıbı + sıralama (mevcut ayrıştırıcının anladığı biçim). */
export function fullResultsHref(intent: SearchIntent, sort: ChatSortKey = "secilen"): string {
  let text = intentSearchText(intent);
  if (intent.priceMin !== null && intent.priceMax !== null) {
    text += ` ${intent.priceMin}-${intent.priceMax} arası`;
  } else if (intent.priceMax !== null) {
    text += ` ${intent.priceMax} tl altı`;
  }
  const params = new URLSearchParams({ q: text });
  const araSort = araSortParam(sort);
  if (araSort) params.set("sort", araSort);
  return `/sohbet?${params.toString()}`;
}

/**
 * Bir arama mesajının ürünleri. Ürünler yalnızca mevcut arama katmanından gelir
 * (`searchByIntent` -> `searchWithFallback`); model çıktısından kart üretilmez.
 * Sonuçlar mesaja kopyalanmadığı için fiyat/stok her gösterimde günceldir. Sekme
 * değişimi model çağırmaz: aynı niyet, yalnızca `sort` farklı.
 * Hata sohbeti bozmaz: yalnızca bu blok kısa bir mesaja döner.
 */
export async function ChatResults({
  intent,
  headingId,
  retryHref,
  conversationId,
  messageSeq,
  sort,
  helpful,
  explanationHelpful = null,
  answerEnabled = false,
  uxV2 = false,
  archived = false,
  compact = false,
  followUpTarget = null,
  timelineEnabled = false,
  userQuery = null,
  earlierQueries = [],
}: {
  intent: SearchIntent;
  headingId: string;
  /** Arama başarısız olursa (zaman aşımı) aynı sohbeti yeniden yükleyen bağlantı; niyet saklıdır. */
  retryHref: string;
  conversationId: string;
  messageSeq: number;
  sort: ChatSortKey;
  helpful: boolean | null;
  /** Karar 0202: değerlendirme sorusuna verilen ayrı oy. */
  explanationHelpful?: boolean | null;
  /** Karar 0203: sonuç cevabı pilotundaki kullanıcı. */
  answerEnabled?: boolean;
  /** Karar 0200 (`CHAT_UX_V2`): özet satırı + kademeli gösterim; kapalıyken bugünkü düzen. */
  uxV2?: boolean;
  /** Karar 0249: önceki bir aramanın bloğu; aynı kartlar, sekme ve internet araması yok. */
  archived?: boolean;
  /** Karar 0291: sonrasında yeni kullanıcı mesajı var; ızgara kompakt önizleme olarak başlar. */
  compact?: boolean;
  /** Plan F3 (karar 0246): güncel turun aksiyon hedefi; yoksa takip önerisi çizilmez. */
  followUpTarget?: ChatActionTarget | null;
  /** `CHAT_RESEARCH_TIMELINE` (varsayılan kapalı): bu turun kalıcı olaylarından tamamlanmış çizelge; olay yoksa hiçbir şey. */
  timelineEnabled?: boolean;
  /** Bu aramayı başlatan HAM kullanıcı mesajı (`intent.query` karşılaştırma ifadesini taşımaz). */
  userQuery?: string | null;
  /** Önceki kullanıcı mesajları, en yeni önce (takip karşılaştırması; karar 0272). */
  earlierQueries?: readonly string[];
}) {
  // Karar 0102: internet araması katalog aramasıyla paralel başlar. Sorgu, modelin
  // çıkardığı niyetin metinsel hâlidir (görsel eki de buna iner; görselin kendisi
  // gitmez). Yalnızca varsayılan sekmede; sekme değişimi yeniden aramaz. Eski blokta
  // internet araması yoktur (ek model çağrısı/maliyet).
  const wantsWebSearch = sort === "secilen" && !archived;
  const startWeb = () => startWebSearch({ kind: "text", text: intentSearchText(intent) });
  // Karar 0233 (`CHAT_TURN_V3`): sonuç turun snapshot'ından okunur; arama görünüm başına BİR kez
  // koşar ve sayfa yenilemesi aramayı (ve ücretli internet aramasını) yeniden başlatmaz.
  const turnV3 = isChatTurnV3Enabled();
  let webSearch = wantsWebSearch && !turnV3 ? startWeb() : null;
  let result: Awaited<ReturnType<typeof searchByIntent>>;
  const timer = createChatTimer();
  try {
    if (turnV3) {
      const loaded = await timer.time("search", () =>
        loadTurnSearch(
          getDatabase(),
          {
            conversationId,
            assistantSeq: messageSeq,
            tab: sort,
            intent,
            sort: sortModeFor(sort, uxV2),
            semanticShadow: sort === "secilen",
          },
          {
            // İnternet araması yalnızca bu istek kataloğu aradığında, onunla paralel başlar.
            onCompute: () => {
              if (wantsWebSearch) webSearch = startWeb();
            },
          },
        ),
      );
      result = loaded.result;
    } else {
      result = await timer.time("search", () =>
        searchByIntent(getDatabase(), intent, {
          pageSize: CHAT_RESULT_LIMIT,
          sort: sortModeFor(sort, uxV2),
          comparisonMessage: userQuery,
          comparisonEarlier: earlierQueries,
          // Karar 0178: gölge olcum yalniz varsayilan sekmede (sekme degisimi ikinci kez olcmez).
          semanticShadow: sort === "secilen",
        }),
      );
    }
    // Yalnizca sure (metin/sorgu yok); `CHAT_TIMING_LOG=true` ile yazilir.
    logChatTimings("search", "ok", timer.finish());
  } catch (error) {
    // Yalnızca sınıf adı: hata mesajı arama metnini taşıyabilir.
    console.error("[sohbet] search failed", error instanceof Error ? error.name : "unknown");
    const timedOut = error instanceof IntentSearchTimeoutError;
    return (
      <div className={styles.results} data-search-mode="failed" role="alert">
        <p className={styles.resultsNote}>
          {timedOut ? CHAT_COPY.searchTimedOut : CHAT_COPY.resultsUnavailable}
        </p>
        <a className={styles.seeAll} href={retryHref}>
          {CHAT_COPY.retryLabel}
        </a>
      </div>
    );
  }
  const { outcome, droppedForPrice, notes, relaxed } = result;
  // Karar 0302 (`CHAT_ADVISOR`, varsayılan KAPALI): yalnız güncel serbest metin turunda ve varsayılan
  // sekmede; ürünler değerlendirmeyi beklemez (`after()`). Strateji atlarsa yer tutucu hiç çizilmez.
  let advisorBlock: ReactNode = null;
  if (followUpTarget !== null && !archived && sort === "secilen" && outcome.mode === "results") {
    const db = getDatabase();
    const [user, turn] = await Promise.all([
      verifySession().catch(() => null),
      loadTurn(db, followUpTarget.turnId).catch(() => null),
    ]);
    if (user && isChatAdvisorEnabled(user.id) && turn?.route === "free_text") {
      const advisorItems = outcome.items.map((item) => ({
        productId: item.productId,
        slug: item.slug,
        title: item.title,
        brandName: item.brandName,
        merchantName: item.merchantName ?? null,
        minPrice: item.minPrice,
        offerCount: item.offerCount,
        foreignPrice: item.foreignPrice ? { fxDate: item.foreignPrice.fxDate } : null,
      }));
      const query = userQuery ?? intentSearchText(intent);
      const plan = await planAdvisor(db, {
        userId: user.id,
        query,
        items: advisorItems,
        freeText: true,
      }).catch(() => null);
      if (plan?.run) {
        const turnId = followUpTarget.turnId;
        after(() =>
          runSnapshotAnalysis(db, {
            userId: user.id,
            turnId,
            query,
            items: advisorItems,
            freeText: true,
            plan,
          }).catch((error) =>
            console.error(
              "[sohbet] advisor failed",
              error instanceof Error ? error.name : "unknown",
            ),
          ),
        );
        advisorBlock = <ChatAnalysisBlock conversationId={conversationId} turnId={turnId} />;
      }
    }
  }
  // Karar 0271: aramanin kullandigi secenekler (karsilastirma degilse `null`).
  const compared = comparisonOptions(userQuery, { query: intent.query, earlier: earlierQueries });
  // Canlı araştırma çizelgesi (kalıcı olaylardan): `Suspense` içinde ayrı async bileşen; ürün kartlarını BEKLETMEZ.
  const timelineTurnId =
    timelineEnabled && followUpTarget !== null && !archived && sort === "secilen"
      ? followUpTarget.turnId
      : null;
  const timelineBlock: ReactNode = timelineTurnId ? (
    <Suspense fallback={null}>
      <CompletedResearchTimeline turnId={timelineTurnId} />
    </Suspense>
  ) : null;
  // Plan F3 (karar 0246): yalnız güncel turda, varsayılan sekmede ve bayrak açıkken.
  const followUpsOn =
    followUpTarget !== null && !archived && sort === "secilen" && isChatFollowUpsEnabled();
  // Karar 0252: facet daraltma yalniz kategorinin profilindeki dolu degerlerden.
  const facetProfile = followUpsOn ? await loadIntentFacetProfile(getDatabase(), intent) : null;
  const followUps = followUpsOn ? buildFollowUps(outcome.items, intent, facetProfile) : [];
  const followUpBlock =
    followUpTarget && followUps.length > 0 ? (
      <ChatFollowUps
        followUps={followUps}
        target={followUpTarget}
        compareProducts={outcome.items
          .filter((item) =>
            followUps.some(
              (f) => f.action.kind === "compare" && f.action.productIds.includes(item.productId),
            ),
          )
          .map(chatToolProduct)}
      />
    ) : null;
  // Karar 0268 (`CHAT_COMPARE_SAFE`, varsayılan KAPALI): karşılaştırma isteğinde, gösterilen
  // ürünlerden görsel karşılaştırma. Saf ve senkron (ek sorgu/model yok); ürün sırası değişmez.
  const plan =
    outcome.mode === "results" && (compared === null || compared.length >= 2)
      ? planSafeComparison(userQuery, outcome.items, process.env, compared)
      : null;
  const comparison = plan
    ? buildComparisonView(
        plan.products.flatMap((p) => outcome.items.filter((i) => i.productId === p.productId)),
        userQuery ?? "",
      )
    : null;
  const webPromise = webSearch;
  const relaxationLines = [
    ...new Set(relaxed.map((r) => relaxationLabel(r)).filter((l): l is string => l !== null)),
    ...notes.map((n) => CHAT_COPY.brandExcludeUnresolved(n.value)),
    ...(result.compareMissing ?? []).flatMap((i) =>
      compared?.[i] ? [CHAT_COPY.compareOptionMissing(compared[i])] : [],
    ),
    ...(compared?.length === 1 ? [CHAT_COPY.comparePartnerUnknown(compared[0] as string)] : []),
  ];
  const noteBlock =
    relaxationLines.length > 0 ? (
      <ul className={styles.relaxed} aria-label={CHAT_COPY.relaxedLabel}>
        {relaxationLines.map((line) => (
          <li key={line} className={styles.relaxedItem}>
            {line}
          </li>
        ))}
      </ul>
    ) : null;

  if (outcome.mode === "empty" || outcome.items.length === 0) {
    // Seçtiklerimiz dışındaki bir sekme boşsa (örn. fırsat sıralaması fiyat istatistiği ister)
    // sekmeler kalır ve neden söylenir; sonuç "yok" denmez.
    const otherTab = sort !== "secilen";
    // Karar 0206: bütçeyle kesilen arama "yok" denmez.
    const incomplete = outcome.trace.truncated && !otherTab;
    const emptyBlock = (
      <>
        <h3 id={headingId} className={styles.resultsHeading}>
          {incomplete
            ? CHAT_COPY.incompleteTitle
            : otherTab
              ? CHAT_COPY.noResultsInTab
              : CHAT_COPY.noResultsTitle}
        </h3>
        <p className={styles.resultsNote}>
          {incomplete
            ? CHAT_COPY.incompleteDescription
            : otherTab
              ? uxV2
                ? CHAT_COPY.noResultsInTabHintV2
                : CHAT_COPY.noResultsInTabHint
              : CHAT_COPY.noResultsDescription}
        </p>
        {noteBlock}
        {followUpTarget ? <ChatCopyButton /> : null}
        {followUpBlock}
      </>
    );
    // Karar 0106: katalog boşken internet aramasının sonucu beklenir; "ürün yok" yalnızca
    // bütün uygun kaynaklar tamamlandıktan sonra söylenir. Arama başarısızsa bu ayrıca belirtilir.
    const waitForWeb = webPromise !== null && !otherTab;
    return (
      <section
        className={styles.results}
        data-search-mode={incomplete ? "incomplete" : "empty"}
        {...(waitForWeb
          ? { "aria-label": CHAT_COPY.resultsRegion }
          : { "aria-labelledby": headingId })}
      >
        {timelineBlock}
        {otherTab ? (
          <ResultTabs conversationId={conversationId} active={sort} countLabel={null} uxV2={uxV2} />
        ) : null}
        {waitForWeb ? (
          <WebOnlyResults promise={webPromise} variant="chat" catalog={[]} empty={emptyBlock} />
        ) : (
          emptyBlock
        )}
      </section>
    );
  }

  const isFallback = outcome.mode === "fallback";
  // Kart fiyatı filtre fiyatından ayrıştıysa elenen kartlar sayıyı bozar: sayı gizlenir.
  const countKnown = !isFallback && droppedForPrice === 0;
  // Karar 0282: yanıt -> ürün sayısı + araştırma adımları -> notlar -> sıralama -> ızgara (+ "Tüm N
  // sonucu gör") -> alternatifler -> değerlendirme -> takip önerileri.
  const previewOn = uxV2 && !isFallback;
  const gridBlock = (
    <>
      <ChatResultGrid
        items={outcome.items}
        labelledBy={headingId}
        preview={previewOn}
        extra={
          webPromise && !isFallback ? (
            <WebGridItems
              promise={webPromise}
              variant="chat"
              // Karar 0200: katalog + internet kartları sekme başına en fazla 30.
              limit={uxV2 ? webCardLimit(outcome.items.length) : undefined}
              catalog={outcome.items.map((item) => ({
                title: item.title,
                imageUrl: item.primaryImageUrl,
              }))}
            />
          ) : null
        }
      />
      {previewOn && outcome.items[0] ? (
        <Suspense fallback={null}>
          <AlternativesStrip
            anchorProductId={outcome.items[0].productId}
            shownIds={new Set(outcome.items.map((item) => item.productId))}
          />
        </Suspense>
      ) : null}
    </>
  );
  return (
    <section className={styles.results} data-search-mode={outcome.mode} aria-labelledby={headingId}>
      <VisuallyHidden as="h3" id={headingId}>
        {isFallback ? CHAT_COPY.closeMatchesHeading : CHAT_COPY.resultsRegion}
      </VisuallyHidden>
      {isFallback ? <p className={styles.resultsHeading}>{CHAT_COPY.closeMatchesHeading}</p> : null}
      {!isFallback && uxV2 ? (
        timelineTurnId ? (
          <Suspense fallback={<SummaryLine headingId={headingId} count={outcome.items.length} />}>
            <CompletedResearchTimeline
              turnId={timelineTurnId}
              count={{ headingId, value: outcome.items.length }}
            />
          </Suspense>
        ) : (
          <SummaryLine headingId={headingId} count={outcome.items.length} />
        )
      ) : (
        timelineBlock
      )}
      {noteBlock}
      {comparison && plan ? (
        <ChatComparisonBlock
          view={comparison}
          notes={visibleCompareNotes(plan.notes)}
          labelId={`sohbet-karsilastirma-${messageSeq}`}
        />
      ) : null}
      {advisorBlock}
      {isFallback || archived ? null : (
        <ResultTabs
          conversationId={conversationId}
          active={sort}
          countLabel={!uxV2 && countKnown ? resultCountLabel(outcome.items.length) : null}
          uxV2={uxV2}
        />
      )}
      {compact ? (
        <ChatCompactResults
          tiles={outcome.items
            .slice(0, compactTileCount(outcome.items.length))
            .map((item) => ({ id: item.productId, imageUrl: item.primaryImageUrl }))}
          total={outcome.items.length}
          aliexpress={isAliExpressImageVariantsEnabled()}
        >
          {gridBlock}
        </ChatCompactResults>
      ) : (
        gridBlock
      )}
      {archived ? null : previewOn ? (
        <ExplanationFeedback
          conversationId={conversationId}
          messageSeq={messageSeq}
          initial={explanationHelpful}
        />
      ) : (
        <ResultFeedback
          conversationId={conversationId}
          messageSeq={messageSeq}
          initial={helpful}
          question={uxV2 ? CHAT_COPY.resultsFeedbackQuestion : undefined}
        />
      )}
      {isFallback ? null : followUpBlock}
    </section>
  );
}
