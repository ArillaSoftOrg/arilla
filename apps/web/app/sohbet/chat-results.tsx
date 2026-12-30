import {
  type AdvisorView,
  buildComparisonView,
  buildFollowUps,
  CHAT_RESULT_LIMIT,
  canSearchLiveProducts,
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
  isExternalAutoEnabled,
  isFeatureUser,
  isWebSearchEnabled,
  loadEarlierGuidance,
  loadIntentFacetProfile,
  loadTurn,
  loadTurnSearch,
  logChatTimings,
  planAdvisor,
  planSafeComparison,
  readAutoShopping,
  readSnapshotAnalysisForUser,
  readTurnEvents,
  readTurnSignals,
  runAutoShopping,
  runExternalShadow,
  runSnapshotAnalysis,
  type SearchIntent,
  searchByIntent,
  TurnSearchError,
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
import { AdvisorEvaluation, AdvisorFollowUps, SuggestionChips } from "./chat-advisor-context.tsx";
import { ChatAutoLiveResults } from "./chat-auto-live.tsx";
import { compactTileCount } from "./chat-compact-results.ts";
import { ChatCompactResults } from "./chat-compact-results.tsx";
import { ChatComparisonBlock } from "./chat-comparison.tsx";
import { CHAT_COPY, relaxationLabel, visibleCompareNotes } from "./chat-copy.ts";
import { ChatCopyButton } from "./chat-copy-button.tsx";
import { ExplanationFeedback } from "./chat-explanation-feedback.tsx";
import { FeaturedPicks, type FeaturedProduct } from "./chat-featured-picks.tsx";
import { ResultFeedback } from "./chat-feedback-client.tsx";
import { ChatFollowUps } from "./chat-follow-ups.tsx";
import { GuidanceText } from "./chat-guidance.tsx";
import type { ChatActionTarget } from "./chat-intent-controls.tsx";
import { AfterReveal } from "./chat-markdown.tsx";
import { ALTERNATIVES_MAX, ALTERNATIVES_MIN, webCardLimit } from "./chat-open.ts";
import { ChatCardActions } from "./chat-product-cards.tsx";
import { chatToolProduct } from "./chat-product-display.ts";
import { ChatResultPreview } from "./chat-result-preview.tsx";
import { ResultCount } from "./chat-result-summary.tsx";
import {
  ChatResultsReload,
  ChatSearchRetry,
  ChatSearchRunning,
  KeepWebResults,
} from "./chat-search-retry.tsx";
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
  columnsKey,
}: {
  items: readonly GridItem[];
  labelledBy: string;
  /** Aynı ızgaranın sonuna eklenen `<li>`ler (karar 0106: internet kartları). */
  extra?: ReactNode;
  /** Karar 0282 (`CHAT_UX_V2`): kompakt önizleme + genişletme. */
  preview?: boolean;
  /** Karar 0306: sütun kararını sekme değişiminde koruyan anahtar. */
  columnsKey?: string;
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
      <ChatResultPreview labelledBy={labelledBy} columnsKey={columnsKey}>
        {cards}
        {extra}
      </ChatResultPreview>
    );
  }
  return (
    <MasonryGrid variant="chat" labelledBy={labelledBy} {...(columnsKey ? { columnsKey } : {})}>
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
        // Sayı ve adımlar TEK açılır satırdır (karar 0306); adım yoksa düz sayı.
        if (count === undefined) return <ResearchTimeline timeline={timeline} />;
        if (timeline.steps.length === 0) return plain;
        return (
          <ResearchTimeline
            timeline={timeline}
            summary={<ResultCount headingId={count.headingId} initial={count.value} />}
          />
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

/** Öne çıkan kartların verisi: ızgarayla aynı kayıt, aynı fiyat kuralları. */
function featuredProducts(items: readonly GridItem[]): FeaturedProduct[] {
  const titles = displayTitleMap(items);
  const aliexpressVariants = isAliExpressImageVariantsEnabled();
  return items.map((item) => {
    const price = priceProps(item, true);
    return {
      productId: item.productId,
      slug: item.slug,
      title: item.title,
      displayTitle: titles.get(item.productId) ?? null,
      brand: item.brandName,
      imageUrl: item.primaryImageUrl,
      minPrice: price.minPrice,
      priceFrom: price.priceFrom ?? false,
      priceLabel: price.priceLabel ?? null,
      seller:
        price.sourceLabel ??
        (price.offerCount !== undefined && price.offerCountLabel
          ? price.offerCountLabel(price.offerCount)
          : null),
      aliexpressVariants,
      tool: chatToolProduct(item),
    };
  });
}

type ResultItems = Awaited<ReturnType<typeof searchByIntent>>["outcome"]["items"];

const ADVISOR_POLL_MS = 500;
/** Başka bir çizimin yürüttüğü değerlendirme: model sınırı (8 sn) + yazma payı. */
const ADVISOR_WAIT_MS = 9_000;

/**
 * Turun değerlendirmesi (karar 0302, 0348): kayıtlıysa okunur, değilse burada yazılır ve BEKLENİR;
 * metin ürün kartlarından önce gelir. Yeni değerlendirme YALNIZ güncel serbest metin turunun
 * varsayılan sekmesinde başlatılır; süresi model istemcisinde sınırlıdır, yetişmeyen kapanır ve
 * sonradan eklenmez. Kullanıcı danışmana açık değilse hiçbir şey yapılmaz.
 */
async function resolveAdvisor({
  conversationId,
  turnId,
  items,
  query,
  budget,
  start,
  imageTurn,
}: {
  imageTurn: boolean;
  conversationId: string;
  turnId: string;
  items: ResultItems;
  query: string;
  /** Arama niyetindeki açık bütçe (TL): danışmanın hesaplanan iddiaları kullanır. */
  budget: { minTry: number | null; maxTry: number | null } | null;
  start: boolean;
}): Promise<AdvisorView | null> {
  const user = await verifySession().catch(() => null);
  if (!user || !isChatAdvisorEnabled(user.id)) return null;
  const db = getDatabase();
  const stored = await readSnapshotAnalysisForUser(db, {
    userId: user.id,
    conversationId,
    turnId,
  }).catch(() => null);
  if (!stored || stored.state === "failed") return null;
  if (stored.state === "ready") return stored.advisor;
  const read = () =>
    readSnapshotAnalysisForUser(db, { userId: user.id, conversationId, turnId }).catch(() => null);
  let started = false;
  if (start) {
    const turn = await loadTurn(db, turnId).catch(() => null);
    if (turn?.route === "free_text") {
      const advisorItems = items.map((item) => ({
        productId: item.productId,
        slug: item.slug,
        title: item.title,
        brandName: item.brandName,
        merchantName: item.merchantName ?? null,
        minPrice: item.minPrice,
        offerCount: item.offerCount,
        foreignPrice: item.foreignPrice ? { fxDate: item.foreignPrice.fxDate } : null,
      }));
      const plan = await planAdvisor(db, {
        userId: user.id,
        query,
        items: advisorItems,
        freeText: true,
        budget,
      }).catch(() => null);
      if (plan?.run && !(imageTurn && plan.strategy?.mode === "guide")) {
        started = true;
        // Karar 0308 ek 2: kullanıcıya zaten verilen rehber (tekrar önleme).
        const earlierGuidance = await loadEarlierGuidance(db, conversationId);
        const job = runSnapshotAnalysis(db, {
          userId: user.id,
          turnId,
          query,
          items: advisorItems,
          freeText: true,
          plan,
          budget,
          earlierGuidance,
          guidance: !imageTurn,
        }).catch((error) =>
          console.error("[sohbet] advisor failed", error instanceof Error ? error.name : "unknown"),
        );
        // Kullanıcı sayfadan ayrılsa da değerlendirme tamamlanıp kaydedilir.
        after(() => job);
        await job;
      }
    }
  }
  if (!started && stored.state !== "computing") return null;
  for (const until = Date.now() + ADVISOR_WAIT_MS; ; ) {
    const view = await read();
    if (view?.state === "ready") return view.advisor;
    if (view?.state !== "computing" || Date.now() > until) return null;
    await new Promise((resolve) => setTimeout(resolve, ADVISOR_POLL_MS));
  }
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
  intro = null,
  guidance = [],
  evaluate,
  imageTurn = false,
  suggestions = [],
}: {
  intent: SearchIntent;
  headingId: string;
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
  /** Asistanın giriş metni; sayı satırının altında çizilir (karar 0306). */
  intro?: ReactNode;
  /** Karar 0348: danışman istendi mi (Director); `undefined`: eski kayıt, kapıya danışman planı karar verir. */
  evaluate?: boolean | undefined;
  /** Karar 0336: bu arama fotoğraflı bir istekten; genel rehber üretilmez. */
  imageTurn?: boolean;
  /** Karar 0336: sorulmayan sorunun seçenekleri; sonuçların altında takip önerisi. */
  suggestions?: readonly string[];
  /** Mesajın kaydedilmiş genel rehber metni (karar 0308): giriş metninden hemen sonra, tek kopya. */
  guidance?: readonly string[];
}) {
  // Karar 0102: internet araması katalog aramasıyla paralel başlar. Sorgu, modelin
  // çıkardığı niyetin metinsel hâlidir (görsel eki de buna iner; görselin kendisi
  // gitmez). Yalnızca varsayılan sekmede; sekme değişimi yeniden aramaz. Eski blokta
  // internet araması yoktur (ek model çağrısı/maliyet).
  const wantsWebSearch = sort === "secilen" && !archived;
  const viewerId = wantsWebSearch ? (await verifySession().catch(() => null))?.id : undefined;
  // Karar 0356: otomatik Google Shopping bu hesapta açıksa ürün bulma TEK sağlayıcıdadır; katalog sonucu bilinmeden
  // her turda koşan Gemini grounding ürün bölümü başlatılmaz (çift ücretli arama yok). Shopping kapalı hesaplarda
  // bugünkü davranış aynen sürer; yorum/inceleme/bilgi araştırması (Director/araştırma) bu yoldan bağımsızdır.
  const autoRouting =
    wantsWebSearch &&
    typeof viewerId === "number" &&
    isExternalAutoEnabled(viewerId) &&
    canSearchLiveProducts(viewerId);
  const startWeb = () =>
    autoRouting ? null : startWebSearch({ kind: "text", text: intentSearchText(intent) }, viewerId);
  // Karar 0233 (`CHAT_TURN_V3`): sonuç turun snapshot'ından okunur; arama görünüm başına BİR kez
  // koşar ve sayfa yenilemesi aramayı (ve ücretli internet aramasını) yeniden başlatmaz.
  const turnV3 = isChatTurnV3Enabled();
  let webSearch = wantsWebSearch && !turnV3 ? startWeb() : null;
  // Karar 0346: internet sonuçları saklanmaz (0102); yenilemede yeniden aranmaz, nedeni söylenir.
  const webKey = `${conversationId}:${messageSeq}`;
  const webNote = () =>
    wantsWebSearch &&
    !autoRouting &&
    turnV3 &&
    !webSearch &&
    isWebSearchEnabled() &&
    isFeatureUser("WEB_SEARCH_USERS", viewerId)
      ? CHAT_COPY.webResultsNotKept
      : null;
  let result: Awaited<ReturnType<typeof searchByIntent>>;
  let turnId: string | null = null;
  // Karar 0356 (gölge mod): katalog sonucu BU istekte hesaplandıysa (yenileme/yeniden denemede değil) bir kez değerlendirilir.
  let searchComputedNow = !turnV3;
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
            // İnternet araması yalnızca bu istek kataloğu İLK KEZ aradığında, onunla paralel başlar:
            // tekrar deneme ve sayfa yenileme yeni ücretli çağrı üretmez (karar 0346).
            onCompute: (attempt) => {
              if (wantsWebSearch && attempt === 1) webSearch = startWeb();
            },
          },
        ),
      );
      result = loaded.result;
      turnId = loaded.turnId;
      searchComputedNow = loaded.computed;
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
    const failure = error instanceof TurnSearchError ? error : null;
    const note =
      failure?.reason === "incomplete"
        ? CHAT_COPY.searchIncomplete
        : failure?.reason === "still_running"
          ? CHAT_COPY.searchStillRunning
          : failure?.reason === "search_timeout" || error instanceof IntentSearchTimeoutError
            ? CHAT_COPY.searchTimedOut
            : CHAT_COPY.resultsUnavailable;
    return (
      <div
        className={styles.results}
        data-search-mode="failed"
        data-search-failure={failure?.reason ?? "service_error"}
      >
        {intro}
        <GuidanceText texts={guidance} />
        <p className={styles.resultsNote} role="alert">
          {note}
          {failure && !failure.canRetry && failure.reason !== "still_running"
            ? ` ${CHAT_COPY.searchRetryExhausted}`
            : null}
        </p>
        {failure === null ? (
          <ChatResultsReload />
        ) : failure.reason === "still_running" ? (
          <ChatSearchRunning />
        ) : failure.canRetry ? (
          <ChatSearchRetry conversationId={conversationId} messageSeq={messageSeq} tab={sort} />
        ) : null}
        {/* Katalog bitmese de ödenmiş internet sonucu atılmaz. */}
        <KeepWebResults id={webKey} note={webNote()}>
          {webSearch ? (
            <WebOnlyResults promise={webSearch} variant="chat" catalog={[]} empty={null} />
          ) : null}
        </KeepWebResults>
      </div>
    );
  }
  // Karar 0356: merkezi dış keşif kararının GÖLGE hesabı. Varsayılan kapalı (`CHAT_EXTERNAL_SHADOW`); açıkken yalnız
  // sayı/sabit kod içeren tek log satırı yazar, sağlayıcı çağırmaz ve akışı/sonucu DEĞİŞTİRMEZ. Hata yutulur.
  if (wantsWebSearch && searchComputedNow && sort === "secilen") {
    await runExternalShadow(
      {
        userId: viewerId ?? null,
        conversationId,
        messageSeq,
        source: imageTurn ? "photo" : "text",
        intent,
        userText: userQuery ?? null,
        result,
        legacy: { grounding: webSearch !== null, shopping: false },
      },
      turnId !== null
        ? { readSignals: () => readTurnSignals(getDatabase(), turnId as string) }
        : {},
    );
  }
  // Karar 0356: belirli ürün güvenilir biçimde tanımlandı ama katalogda yoksa (ya da bütçeye uyan ürün yoksa) Google
  // Shopping otomatik aranır. Bayrak kapalıyken hiçbir şey yapmaz. Aynı mesaj yenilenince YENİ çağrı yok: kayıtlı sonuç
  // okunur. Hata/kota/sağlayıcı sorunu katalog sonucunu ETKİLEMEZ.
  let autoBlock: ReactNode = null;
  if (wantsWebSearch && typeof viewerId === "number" && isExternalAutoEnabled(viewerId)) {
    try {
      let payload = null;
      if (searchComputedNow) {
        const signals =
          turnId !== null ? await readTurnSignals(getDatabase(), turnId).catch(() => null) : null;
        const outcome = await runAutoShopping(getDatabase(), {
          userId: viewerId,
          conversationId,
          messageSeq,
          source: imageTurn ? "photo" : "text",
          intent,
          userText: userQuery ?? null,
          result,
          need: signals?.need ?? null,
          imageConfidence: signals?.imageConfidence ?? null,
          legacyGrounding: webSearch !== null,
        });
        payload = outcome.state === "shown" ? outcome.payload : null;
      } else {
        payload = await readAutoShopping(conversationId, messageSeq);
      }
      if (payload) {
        autoBlock = (
          <ChatAutoLiveResults
            payload={payload}
            conversationId={conversationId}
            headingId={`${headingId}-otomatik`}
          />
        );
      }
    } catch {
      autoBlock = null;
    }
  }
  const { outcome, droppedForPrice, notes, relaxed } = result;
  // Karar 0306: değerlendirme, öne çıkanlar ve karşılaştırma turun "Seçtiklerimiz" sonucuna bağlıdır;
  // sekme değişince kaybolmaz. Anlık görüntü varken bu okuma yeni arama koşturmaz.
  let primary = result.outcome;
  if (sort !== "secilen" && turnId !== null) {
    const selected = await loadTurnSearch(getDatabase(), {
      conversationId,
      assistantSeq: messageSeq,
      tab: "secilen",
      intent,
      sort: sortModeFor("secilen", uxV2),
    }).catch(() => null);
    if (selected) primary = selected.result.outcome;
  }
  const advisor =
    // Karar 0308 ek 2: sonuç yokken de (0 ürün) genel rehberlik sürer; ürün seçimi yoktur.
    turnId !== null &&
    ((primary.mode === "results" && primary.items.length > 0) || primary.mode === "empty")
      ? await resolveAdvisor({
          imageTurn,
          conversationId,
          turnId,
          items: primary.items,
          query: userQuery ?? intentSearchText(intent),
          budget: { minTry: intent.priceMin, maxTry: intent.priceMax },
          // Sonuç yokken genel rehberlik karardan bağımsız sürer (karar 0308 ek 2).
          start:
            followUpTarget !== null &&
            !archived &&
            sort === "secilen" &&
            (evaluate !== false || primary.mode === "empty"),
        })
      : null;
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
    primary.mode === "results" && (compared === null || compared.length >= 2)
      ? planSafeComparison(userQuery, primary.items, process.env, compared)
      : null;
  const comparison = plan
    ? buildComparisonView(
        plan.products.flatMap((p) => primary.items.filter((i) => i.productId === p.productId)),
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

  const empty = outcome.mode === "empty" || outcome.items.length === 0;
  // Seçtiklerimiz dışındaki bir sekme boşsa (örn. fırsat sıralaması fiyat istatistiği ister)
  // sekmeler kalır ve neden söylenir; sonuç "yok" denmez.
  const otherTab = sort !== "secilen";
  // Karar 0206: bütçeyle kesilen arama "yok" denmez.
  const incomplete = empty && outcome.trace.truncated && !otherTab;
  const emptyBlock = empty ? (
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
    </>
  ) : null;

  // Turun hiç sonucu yok: değerlendirme, sekme ve ızgara da yoktur.
  if (empty && !otherTab) {
    const block = (
      <>
        {emptyBlock}
        {noteBlock}
        {autoBlock}
        {followUpTarget ? <ChatCopyButton /> : null}
        {followUpBlock}
        {archived ? null : <SuggestionChips texts={suggestions} />}
      </>
    );
    // Karar 0106: katalog boşken internet aramasının sonucu beklenir; "ürün yok" yalnızca
    // bütün uygun kaynaklar tamamlandıktan sonra söylenir. Arama başarısızsa bu ayrıca belirtilir.
    const waitForWeb = webPromise !== null;
    return (
      <section
        className={styles.results}
        data-search-mode={incomplete ? "incomplete" : "empty"}
        {...(waitForWeb
          ? { "aria-label": CHAT_COPY.resultsRegion }
          : { "aria-labelledby": headingId })}
      >
        {intro}
        <GuidanceText texts={guidance} />
        <AdvisorEvaluation advisor={advisor} shownGuidance={guidance} />
        {timelineBlock}
        <AfterReveal>
          {waitForWeb ? (
            <WebOnlyResults promise={webPromise} variant="chat" catalog={[]} empty={block} />
          ) : (
            block
          )}
          {webPromise ? null : <KeepWebResults id={webKey} note={webNote()} />}
        </AfterReveal>
      </section>
    );
  }

  const isFallback = outcome.mode === "fallback";
  // Kart fiyatı filtre fiyatından ayrıştıysa elenen kartlar sayıyı bozar: sayı gizlenir.
  const countKnown = !isFallback && droppedForPrice === 0;
  // Karar 0348: ürün sayısı + adımlar -> tek metin (giriş, rehber, değerlendirme) -> metin bitince öne
  // çıkanlar -> karşılaştırma -> aksiyonlar -> sıralama -> ızgara -> alternatifler -> takip önerileri.
  const previewOn = uxV2 && !isFallback;
  const columnsKey = `${conversationId}:${messageSeq}`;
  const gridBlock = empty ? null : (
    // Sıra sekmeye göre değiştiğinden ızgara yeniden kurulur; sütun kararı `columnsKey` ile korunur.
    <div key={sort} className={styles.gridBlock}>
      <ChatResultGrid
        items={outcome.items}
        labelledBy={headingId}
        preview={previewOn}
        columnsKey={columnsKey}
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
    </div>
  );
  // Değerlendirmenin hemen ardından gelen şerit: açıklama oyu + kopyala. Ürün uygunluğu oyu
  // (`ResultFeedback`) ayrı bir sorudur, ızgaranın altında kalır.
  const actions = archived ? (
    <ChatCopyButton />
  ) : previewOn ? (
    <ExplanationFeedback
      conversationId={conversationId}
      messageSeq={messageSeq}
      initial={explanationHelpful}
    />
  ) : null;
  const shownCount = empty ? primary.items.length : outcome.items.length;
  const pickedIds = new Set(advisor?.picks.map((pick) => pick.productId) ?? []);
  const body = (
    <>
      {!isFallback && uxV2 ? (
        timelineTurnId ? (
          <Suspense fallback={<SummaryLine headingId={headingId} count={shownCount} />}>
            <CompletedResearchTimeline
              turnId={timelineTurnId}
              count={{ headingId, value: shownCount }}
            />
          </Suspense>
        ) : (
          <SummaryLine headingId={headingId} count={shownCount} />
        )
      ) : (
        timelineBlock
      )}
      {intro}
      <GuidanceText texts={guidance} />
      <AdvisorEvaluation advisor={advisor} shownGuidance={guidance} />
      <AfterReveal>
        {noteBlock}
        {advisor && advisor.picks.length > 0 ? (
          <FeaturedPicks
            picks={advisor.picks}
            products={
              new Map(
                featuredProducts(primary.items.filter((item) => pickedIds.has(item.productId))).map(
                  (product) => [product.productId, product],
                ),
              )
            }
          />
        ) : null}
        {comparison && plan ? (
          <ChatComparisonBlock
            view={comparison}
            notes={visibleCompareNotes(plan.notes)}
            labelId={`sohbet-karsilastirma-${messageSeq}`}
          />
        ) : null}
        {actions}
        {isFallback || archived ? null : (
          <ResultTabs
            conversationId={conversationId}
            active={sort}
            countLabel={!uxV2 && countKnown ? resultCountLabel(outcome.items.length) : null}
            uxV2={uxV2}
          />
        )}
        {emptyBlock}
        {compact && !empty ? (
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
        {autoBlock}
        {webPromise || archived ? null : <KeepWebResults id={webKey} note={webNote()} />}
        {archived || previewOn ? null : (
          <ResultFeedback
            conversationId={conversationId}
            messageSeq={messageSeq}
            initial={helpful}
            question={uxV2 ? CHAT_COPY.resultsFeedbackQuestion : undefined}
          />
        )}
        {/* Tek kompakt takip alanı: katalog önerileri ve danışman önerileri aynı sarmalanan satırda. */}
        <section className={styles.followUpGroup} aria-label={CHAT_COPY.followUpsLabel}>
          {archived ? null : <SuggestionChips texts={suggestions} />}
          {isFallback ? null : followUpBlock}
          {followUpTarget && !archived ? (
            <AdvisorFollowUps
              advisor={advisor}
              exclude={followUps.map((followUp) => followUp.label)}
            />
          ) : null}
        </section>
      </AfterReveal>
    </>
  );
  return (
    <section
      className={styles.results}
      data-search-mode={outcome.mode}
      {...(empty ? { "aria-label": CHAT_COPY.resultsRegion } : { "aria-labelledby": headingId })}
    >
      {empty ? null : (
        <VisuallyHidden as="h3" id={headingId}>
          {isFallback ? CHAT_COPY.closeMatchesHeading : CHAT_COPY.resultsRegion}
        </VisuallyHidden>
      )}
      {isFallback ? <p className={styles.resultsHeading}>{CHAT_COPY.closeMatchesHeading}</p> : null}
      {body}
    </section>
  );
}
