/**
 * Sohbetin mobil görünümü (karar 0345): `chat-thread.tsx` + `chat-results.tsx` ile AYNI okumalar,
 * JSON bloklar olarak. Tek model çağrısı güncel arama turunun danışman değerlendirmesidir (karar 0356;
 * web ile aynı yol ve aynı saklanan sonuç); metin ürün kartlarından önce gelir.
 */
import {
  type AutoLivePayload,
  advisorText,
  buildComparisonView,
  type ChatComparisonRow,
  type ChatComparisonView,
  type ChatMessageView,
  chatLinkFailureCopy,
  composeSearchTurn,
  decodeInputs,
  defaultLiveSessionStore,
  ensureLinkResearch,
  ensureTurn,
  findResearchSimilar,
  getChatLinkView,
  isChatImageEnabled,
  isChatLiveImagesEnabled,
  isChatResearchEnabled,
  isChatTurnV3Enabled,
  isImageTurn,
  isSafeCompareEnabled,
  isSharedTurnWorkEnabled,
  loadAnswerProductCards,
  loadChatLinkResults,
  loadConversation,
  loadLiveChatCards,
  loadResearchProducts,
  loadResearchRuns,
  type MobileBlock,
  type MobileComparison,
  type MobileConversation,
  type MobileMessage,
  type MobileQuestion,
  noteLeagueLinkResult,
  planAssistantMessage,
  type ResearchRunView,
  readLiveEntry,
  readTurnEvents,
  type SessionUser,
} from "@arilla/core";
import { autoLiveSections, CHAT_LIVE_AUTO_COPY } from "@arilla/core/chat-auto-sections";
import { standaloneResearchNote } from "@arilla/core/chat-message-plan";
import {
  buildResearchTimeline,
  isChatResearchTimelineEnabled,
} from "@arilla/core/research-timeline";
import { getDatabase } from "@arilla/db";
import { formatTRY } from "@arilla/ui";
import { CHAT_COPY, CHAT_LINK_COPY } from "../../../../sohbet/chat-copy.ts";
import {
  formatSourcePrice,
  hasLinkResults,
  linkScreenFor,
} from "../../../../sohbet/chat-link-model.ts";
import {
  autoHasExact,
  autoHasProducts,
  CHAT_LIVE_COPY,
  CHAT_LIVE_FOLLOW_COPY,
  formatLiveKurus,
  LISTING_COPY,
  liveCardPriceLine,
  liveConditionLabel,
} from "../../../../sohbet/chat-live-model.ts";
import { resolveGuestSearch, searchGuestItems } from "../../../../sohbet/guest-search.ts";
import { RESEARCH_COPY } from "../../../../sohbet/research-copy.ts";
import { sourceEntries } from "../../../../sohbet/research-sources.ts";
import { stepLabel, timelineSummary } from "../../../../sohbet/research-timeline-copy.ts";
import { mobileProducts } from "./products.ts";

type AssistantView = Extract<ChatMessageView, { role: "assistant" }>;
type ResultView = Extract<AssistantView, { kind: "search" | "notice" }>;
type Db = ReturnType<typeof getDatabase>;

const ROW_LABELS: Record<ChatComparisonRow["key"], string> = {
  condition: "Durum (başlığa göre)",
  brand: "Marka",
  store: "Mağaza",
  offers: "Teklif sayısı",
  titleValues: "Başlıktaki değerler",
};

const text = (markdown: string): MobileBlock => ({ type: "text", markdown });

/** `MOBILE_COMPOSER=legacy`: web ile kapatılan farklar eski haline döner (geri alma). */
const isMobileComposerAligned = () =>
  process.env.MOBILE_COMPOSER?.trim().toLowerCase() !== "legacy";

export function mobileQuestion(question: {
  id: string;
  title: string;
  options: readonly { label: string; value: string }[];
  mode?: string;
  allowCustomAnswer: boolean;
  skippable: boolean;
}): MobileQuestion {
  return {
    id: question.id,
    title: question.title,
    options: question.options.map((o) => ({ label: o.label, value: o.value })),
    multi: question.mode === "multi",
    ...(question.mode === "single" || question.mode === "multi" || question.mode === "open"
      ? { mode: question.mode }
      : {}),
    allowCustomAnswer: question.allowCustomAnswer,
    skippable: question.skippable,
  };
}

function comparisonBlock(view: ChatComparisonView, notes: readonly string[]): MobileBlock {
  const cards = mobileProducts(view.items);
  const gap = view.priceGap;
  const gapLine = view.conditionMismatch
    ? CHAT_COPY.compareGapCondition
    : !gap
      ? CHAT_COPY.compareGapUnknown
      : [
          gap.amountTry === 0
            ? CHAT_COPY.compareSamePrice
            : CHAT_COPY.compareGap(formatTRY(gap.amountTry * 100), gap.percent),
          ...(gap.approximate ? [CHAT_COPY.compareApproximate] : []),
          ...(gap.startingPrices ? [CHAT_COPY.compareStartingPrices] : []),
        ].join(" · ");
  const comparison: MobileComparison = {
    columns: cards.map((c) => ({ title: c.title, price: c.price, slug: c.slug })),
    rows: view.rows.map((row) => ({
      label: ROW_LABELS[row.key],
      values: row.values.map(
        (value) =>
          value ??
          (row.key === "titleValues" ? CHAT_COPY.compareNoDistinct : CHAT_COPY.compareUnknown),
      ),
    })),
    notes: [gapLine, ...notes],
  };
  return { type: "comparison", comparison };
}

function sameSentence(content: string, title: string | undefined): boolean {
  const fold = (value: string) => value.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
  return title !== undefined && fold(content) === fold(title);
}

/** Web'deki biten tur çizelgesi (`CompletedResearchTimeline`): telefonda satır ürün sayısını söyler. */
async function completedTimeline(
  db: Db,
  turnId: string,
  count: number,
): Promise<MobileBlock | null> {
  const events = await readTurnEvents(db, turnId, 0).catch(() => []);
  const timeline = buildResearchTimeline(
    events.map((e) => ({ seq: e.eventSeq, kind: e.kind, payload: e.payload })),
  );
  if (timeline.status === "waiting" || timeline.status === "running") return null;
  return {
    type: "timeline",
    summary:
      timeline.status === "completed" && count > 0
        ? CHAT_COPY.summary(count)
        : timelineSummary(timeline),
    steps: timeline.steps.map((step) => ({
      label: stepLabel(step),
      failed: step.state === "failed",
    })),
  };
}

async function searchBlocks(
  db: Db,
  input: {
    conversationId: string;
    message: ResultView;
    intent: NonNullable<ResultView["intent"]>;
    latest: boolean;
    userQuery: string | null;
    earlierQueries: string[];
    awaitingReply: boolean;
    userId: number;
    imageTurn: boolean;
    /** Karar 0291: sonrasında yeni kullanıcı mesajı var. */
    archived: boolean;
    /** Araştırma başlayamadı/yarıda kaldı: giriş metninin yerine geçen not (web ile aynı). */
    replaced: "started" | "budget" | null;
  },
): Promise<MobileBlock[]> {
  const { conversationId, message, intent, latest, userQuery } = input;
  const aligned = isMobileComposerAligned();
  const current = latest && !input.awaitingReply && isChatTurnV3Enabled();
  const turn = await composeSearchTurn(db, {
    userId: input.userId,
    conversationId,
    messageSeq: message.seq,
    intent,
    tab: "secilen",
    uxV2: true,
    userQuery,
    earlierQueries: input.earlierQueries,
    imageTurn: input.imageTurn,
    live: latest && isSharedTurnWorkEnabled(),
    current,
  });
  if (turn.kind === "failed") {
    // Web'deki `ChatSearchRetry` kuralı: hakkı kalan hata yeniden denenebilir.
    const retry = turn.canRetry && turn.reason !== "still_running";
    return [
      {
        type: "failed",
        title: turn.note,
        description: "",
        ...(retry ? { retry: { seq: message.seq } } : {}),
      },
    ];
  }

  const { result, auto, advisor, noteLines, comparison, empty } = turn;
  const { outcome } = result;
  const blocks: MobileBlock[] = [];
  const partnerLine =
    !aligned && turn.compared?.length === 1
      ? CHAT_COPY.comparePartnerUnknown(turn.compared[0] as string)
      : null;
  const lines = noteLines.filter((line) => line !== partnerLine);
  if (lines.length > 0) blocks.push({ type: "notes", lines });
  if (turn.turnId !== null && latest && !input.awaitingReply && isChatResearchTimelineEnabled()) {
    const timeline = await completedTimeline(db, turn.turnId, outcome.items.length);
    if (timeline) blocks.push(timeline);
  }
  if (input.replaced) {
    blocks.unshift(
      text(
        input.replaced === "budget"
          ? (RESEARCH_COPY.failures.budget ?? "")
          : auto && autoHasProducts(auto)
            ? RESEARCH_COPY.catalogInsteadWithWeb
            : RESEARCH_COPY.catalogInstead,
      ),
    );
  }
  const autoShown = auto ? await autoBlocks(conversationId, auto) : [];
  // Tam karşılık bulunduysa katalog sonuçlarının ÜSTÜNDE (web ile aynı).
  const autoOnTop = auto ? autoHasExact(auto) : false;
  if (empty) {
    if (aligned && advisor) blocks.push(text(advisorText(advisor)));
    blocks.push(
      text(
        aligned && turn.incomplete
          ? `**${CHAT_COPY.incompleteTitle}**\n\n${CHAT_COPY.incompleteDescription}`
          : `**${CHAT_COPY.noResultsTitle}**\n\n${CHAT_COPY.noResultsDescription}`,
      ),
    );
    blocks.push(...autoShown);
  } else {
    if (advisor) blocks.push(text(advisorText(advisor)));
    if (autoOnTop) blocks.push(...autoShown);
    // Web düzeni: güncel turda ürünler önizlemeli, sonrasında yeni mesaj olan aramada kompakt.
    blocks.push({
      type: "products",
      heading: null,
      layout: input.archived ? "compact" : "preview",
      products: mobileProducts(turn.pickedItems),
    });
    if (comparison) blocks.push(comparisonBlock(comparison.view, comparison.notes));
    if (!autoOnTop) blocks.push(...autoShown);
  }

  // Takip çipleri yalnız güncel, cevaplanmış turda (web'deki `followUpTarget` kuralı).
  const chips = turn.followUps.filter((f) => f.action.kind !== "compare");
  if (chips.length > 0 && (aligned || !empty)) {
    const stateVersion = message.seq - 1;
    const sourceTurnId = turn.turnId ?? (await ensureTurn(db, conversationId, stateVersion)).id;
    blocks.push({
      type: "chips",
      chips: chips.map((f) => ({
        label: f.label,
        envelope: {
          action: f.action,
          label: f.label,
          source: "deterministic",
          sourceTurnId,
          stateVersion,
        },
      })),
    });
  }
  return blocks;
}

async function linkBlocks(
  db: Db,
  conversationId: string,
  message: ResultView,
  /** Yalnız güncel link bloğunda; eski blokta `null` (lig kaydı yazılmaz). */
  viewerId: number | null,
  /** Araştırma cevabı yayımlandıysa hata bloğunun yerine kısa not (web ile aynı). */
  researched: boolean,
): Promise<MobileBlock[]> {
  const link = message.link;
  if (!link || (link.requestId === null && link.errorCode !== "queue_unavailable")) return [];
  try {
    const view = await getChatLinkView(db, link);
    const screen = linkScreenFor(view);
    if (screen.kind === "pending") return [{ type: "pending", reason: "link" }];
    const results = await loadChatLinkResults(db, link, view);
    if (screen.kind === "failure" && (!results || !hasLinkResults(results))) {
      if (link.requestId === null) return [];
      if (researched) return [text(CHAT_LINK_COPY.researchedFromUrlNote)];
      const copy = chatLinkFailureCopy(screen.code, { imageEnabled: isChatImageEnabled() });
      return [{ type: "failed", title: copy.title, description: copy.description }];
    }
    if (!results) return [];
    // Karar 0381/0390: web ile aynı lig kaydı (yalnız güncel link bloğu; kanca fırlatmaz).
    if (viewerId !== null && isSharedTurnWorkEnabled()) {
      await noteLeagueLinkResult(db, {
        userId: viewerId,
        conversationId,
        messageSeq: message.seq,
        productIds: [...results.same, ...results.variants, ...results.similar].map(
          (item) => item.productId,
        ),
      });
    }
    const blocks: MobileBlock[] = [];
    const state = view.state === "resolved" ? view.linkState : null;
    if (state) {
      blocks.push({
        type: "linkSource",
        site: state.source.site,
        title: state.source.title,
        price: formatSourcePrice(state.source),
        offerId: state.offerId,
      });
    }
    for (const [heading, items] of [
      ["Aynı ürün", results.same],
      ["Diğer seçenekler", results.variants],
      ["Benzer ürünler", results.similar],
    ] as const) {
      if (items.length > 0) {
        blocks.push({ type: "products", heading, products: mobileProducts(items) });
      }
    }
    if (!hasLinkResults(results)) {
      const copy = chatLinkFailureCopy("empty", { imageEnabled: isChatImageEnabled() });
      blocks.push({ type: "failed", title: copy.title, description: copy.description });
    }
    return blocks;
  } catch (error) {
    console.error("[mobil] link failed", error instanceof Error ? error.name : "unknown");
    const copy = chatLinkFailureCopy("unexpected", { imageEnabled: isChatImageEnabled() });
    return [{ type: "failed", title: copy.title, description: copy.description }];
  }
}

interface LiveAdvice {
  summary: string | null;
  advice: string | null;
  notes: string[];
  picks: { title: string; label: string; reason: string; caveat: string | null }[];
}

async function liveBlocks(
  conversationId: string,
  live: NonNullable<ResultView["live"]>,
): Promise<MobileBlock[]> {
  const blocks: MobileBlock[] = [];
  const store = defaultLiveSessionStore();
  const follow = live.follow;
  if (follow?.outcome === "ok" && follow.entry !== null) {
    const entry = await readLiveEntry(store, conversationId, follow.entry);
    if (entry === null) {
      blocks.push({ type: "notes", lines: [CHAT_LIVE_FOLLOW_COPY.expired] });
    } else {
      const C = CHAT_LIVE_FOLLOW_COPY;
      if (entry.kind === "compare") {
        const { rows } = entry.comparison;
        blocks.push({
          type: "comparison",
          comparison: {
            columns: rows.map((r) => ({
              title: r.title,
              price: formatLiveKurus(r.priceKurus),
              slug: null,
            })),
            rows: [
              { label: C.sellers, values: rows.map((r) => r.sellers.join(", ") || C.unknown) },
              ...(rows[0]?.facts ?? []).map((fact) => ({
                label: fact.label,
                values: rows.map(
                  (r) => r.facts.find((f) => f.key === fact.key)?.value ?? C.unknown,
                ),
              })),
            ],
            notes: [...entry.comparison.unknowns, ...entry.comparison.notes],
          },
        });
      } else {
        const { facts } = entry;
        const lines = [
          facts.lowest
            ? `${C.lowest}: ${formatLiveKurus(facts.lowest.priceKurus)} · ${facts.lowest.title}`
            : null,
          facts.highest
            ? `${C.highest}: ${formatLiveKurus(facts.highest.priceKurus)} · ${facts.highest.title}`
            : null,
          ...facts.notes,
        ].filter((l): l is string => l !== null);
        blocks.push({ type: "notes", lines });
      }
      const ai = (entry.ai ?? null) as LiveAdvice | null;
      if (ai) {
        blocks.push(
          text(
            [
              `_${C.aiTitle} · ${C.aiNote}_`,
              ai.summary,
              ...ai.picks.map(
                (p) =>
                  `- **${p.title}** (${p.label}): ${p.reason}${p.caveat ? ` ${p.caveat}` : ""}`,
              ),
              ai.advice,
              ...ai.notes,
            ]
              .filter(Boolean)
              .join("\n\n"),
          ),
        );
      } else if (follow.ai === "unavailable") {
        blocks.push({ type: "notes", lines: [C.aiUnavailable] });
      }
    }
  }
  if (live.status !== "ok" || live.refs.length === 0) return blocks;
  const loaded = await loadLiveChatCards(store, conversationId, live.refs);
  if (loaded.state === "expired") {
    blocks.push({ type: "notes", lines: [CHAT_LIVE_COPY.expired] });
    return blocks;
  }
  blocks.push({
    type: "live",
    note: live.kind === "secondhand" ? LISTING_COPY.sourceNote : CHAT_LIVE_COPY.sourceNote,
    cards: loaded.cards.map((card) => ({
      ref: card.ref,
      title: card.title,
      priceLine: liveCardPriceLine(card),
      badge: card.listing ? LISTING_COPY.badge : CHAT_LIVE_COPY.sourceBadge,
      condition: liveConditionLabel(card.condition ?? null),
      sellers: card.listing
        ? card.listing.platform
        : card.sellers.length > 0
          ? `${CHAT_LIVE_COPY.sellersFrom}: ${card.sellers.join(", ")} · ${CHAT_LIVE_COPY.offers(card.offerCount)}`
          : "",
      note: card.note ?? null,
      imagePath:
        card.imageSrc && isChatLiveImagesEnabled()
          ? `/chats/${conversationId}/live-images/${card.ref}`
          : null,
      listing: card.listing !== undefined,
    })),
  });
  return blocks;
}

/** Web'deki kapalı "Araştırma adımları" satırı. */
async function autoBlocks(
  conversationId: string,
  payload: AutoLivePayload,
): Promise<MobileBlock[]> {
  const blocks: MobileBlock[] = [text(CHAT_LIVE_AUTO_COPY.intro)];
  for (const section of autoLiveSections(payload)) {
    if (section.kind === "note") {
      blocks.push(text(section.text));
      continue;
    }
    blocks.push(text(`### ${section.title}`), ...(await liveBlocks(conversationId, section.live)));
  }
  return blocks;
}

function researchStepsBlock(run: ResearchRunView): MobileBlock[] {
  const { queries, sources } = run.steps;
  if (sources.length === 0) return [];
  return [
    {
      type: "timeline",
      summary: RESEARCH_COPY.steps(queries.length, sources.length),
      steps: [...queries, ...new Set(sources.map((s) => s.domain))].map((label) => ({
        label,
        failed: false,
      })),
    },
  ];
}

/** Web'deki kapalı "Kaynaklar" paneli (aynı tekilleştirme). */
function sourcesBlock(run: ResearchRunView): MobileBlock[] {
  if (!run.report) return [];
  const sources = sourceEntries(run.report, run.claims).map((entry) => ({
    publisher: entry.publisher,
    title: entry.title,
    url: entry.url,
  }));
  return sources.length > 0 ? [{ type: "sources", sources }] : [];
}

function researchBlocks(run: ResearchRunView, standalone: boolean): MobileBlock[] {
  if (run.status === "skipped") {
    // Karar 0413: web ile aynı karar (`standaloneResearchNote`); atlanan koşu başarısızlık değildir, yalnız gizlilik notu var.
    const note = standaloneResearchNote(run);
    if (note === "privacy") return [text(RESEARCH_COPY.privacySkipped)];
    // Yönlendirme yalnız aramasız mesajda (web: `standalone`); arama mesajında sonuçlar zaten altta.
    return standalone && note === "skipped" ? [text(RESEARCH_COPY.skippedNoResults)] : [];
  }
  // Web'deki `ResearchLive`: süren koşu kendi adımlarını ve bölümlerini yoklayarak gösterir.
  if (run.status === "queued" || run.status === "running") {
    return [{ type: "pending", reason: "research" }];
  }
  const report = run.report;
  // Karar 0348/0356: yayımlanan bölümler (danışman değerlendirmesi dahil) web ile aynı metindir.
  if (report && run.texts.length > 0) {
    return [
      text([...run.texts, report.partial ? RESEARCH_COPY.rest : null].filter(Boolean).join("\n\n")),
    ];
  }
  if (report) {
    const sentences = (list: readonly { text: string }[]) => list.map((s) => s.text).join(" ");
    const markdown = [
      report.title ? `## ${report.title}` : null,
      sentences(report.verdict),
      ...report.sections.map(
        (section) =>
          `${section.title ? `### ${section.title}\n\n` : ""}${
            section.list
              ? section.sentences.map((s) => `- ${s.text}`).join("\n")
              : sentences(section.sentences)
          }`,
      ),
      ...(report.gaps ?? []),
      report.partial ? RESEARCH_COPY.rest : null,
    ];
    return [text(markdown.filter(Boolean).join("\n\n"))];
  }
  if (run.clarify) return [text(run.clarify)];
  // Karar 0348: yarıda kalan koşuda yayımlanan bölümler kalır ve eksik olduğu söylenir.
  if (run.texts.length > 0) {
    const end = run.status === "cancelled" ? RESEARCH_COPY.stopped : RESEARCH_COPY.rest;
    return [text([...run.texts, end].join("\n\n"))];
  }
  if (run.failure) return [{ type: "failed", title: run.failure, description: "" }];
  return [];
}

/** Karar 0348: biten araştırmanın anlattığı modellerin kartları; fiyat her gösterimde güncel okunur. */
async function researchProductBlocks(db: Db, run: ResearchRunView): Promise<MobileBlock[]> {
  const ids = [...new Set(Object.values(run.products).flat())];
  const items =
    ids.length === 0
      ? []
      : await loadResearchProducts(db, ids, run.constraints?.budgetMax ?? null).catch(() => []);
  if (items.length > 0)
    return [{ type: "products", heading: null, products: mobileProducts(items) }];
  // Karar 0414: aranan model katalogda yok; web ile aynı çekirdek karar (araştırmanın özellikleriyle yakın ürünler).
  const similar = await findResearchSimilar(db, run).catch(() => []);
  return similar.length > 0
    ? [
        {
          type: "products",
          heading: RESEARCH_COPY.similarHeading,
          products: mobileProducts(similar),
        },
      ]
    : [];
}

export async function loadMobileConversation(
  user: SessionUser,
  conversationId: string,
): Promise<MobileConversation | null> {
  const db = getDatabase();
  const view = await loadConversation(db, { userId: user.id, conversationId });
  if (!view) return null;
  const messages = view.messages;
  const lastSeq = messages.at(-1)?.seq ?? 0;
  const latestSearchSeq = messages
    .filter((m) => m.role === "assistant" && m.kind === "search")
    .at(-1)?.seq;
  const latestLinkSeq = messages
    .filter((m) => m.role === "assistant" && m.kind === "notice" && m.link)
    .at(-1)?.seq;
  if (isChatResearchEnabled(user.id)) {
    await ensureLinkResearch(db, { userId: user.id, conversationId: view.id, messages }).catch(() =>
      console.error("[mobil] link research queue failed"),
    );
  }
  const research = isChatResearchEnabled(user.id)
    ? await loadResearchRuns(db, { userId: user.id, conversationId: view.id }).catch(() => [])
    : [];
  const answers = messages.flatMap((m) =>
    m.role === "assistant" && m.kind === "notice" && m.answerRefs
      ? [{ seq: m.seq, references: m.answerRefs }]
      : [],
  );
  const answerCards = answers.length
    ? await loadAnswerProductCards(db, {
        userId: user.id,
        conversationId: view.id,
        answers,
      }).catch(() => new Map<number, never[]>())
    : new Map<number, never[]>();
  const queryAt = (seq: number) =>
    messages.find((m) => m.role === "user" && m.seq === seq - 1)?.content ?? null;

  const aligned = isMobileComposerAligned();
  const out: MobileMessage[] = [];
  // Sırayla: her blok en çok birkaç okuma yapar, havuz tek sohbet için tüketilmez.
  for (const message of messages) {
    if (message.role === "user") {
      out.push({
        id: message.id,
        seq: message.seq,
        role: "user",
        text: message.kind === "skip" ? CHAT_COPY.skippedAnswer : message.content,
        imagePath: message.attachmentId ? `/attachments/${message.attachmentId}` : null,
      });
      continue;
    }
    const blocks: MobileBlock[] = [];
    const run = research.find((r) => r.assistantSeq === message.seq);
    // Karar 0390: neyin gösterileceği web ile aynı kuraldan gelir.
    const plan = planAssistantMessage({
      message,
      lastSeq,
      searching: message.kind === "search" && message.intent !== null,
      run,
    });
    const { catalogInstead, answering, softPending } = plan;
    const replaced = aligned ? plan.replacedIntro : null;
    const guidance = message.guidance ?? [];
    const introAt = blocks.length;
    // Bekleyen sorunun kartı metni zaten söyler; aynı cümle ayrıca yazılmaz (web: mobil panel).
    const asked =
      message.kind === "clarify" &&
      message.seq === lastSeq &&
      !run &&
      sameSentence(message.content, view.pendingQuestion?.title);
    if ((!answering || run?.reply) && !replaced) {
      if (!asked) blocks.push(text(message.content));
      blocks.push(...guidance.map(text));
    }

    if (message.kind === "clarify") {
      if (message.seq === lastSeq && view.pendingQuestion && !run) {
        blocks.push({ type: "question", question: mobileQuestion(view.pendingQuestion) });
      } else if (message.question?.title && !message.content.includes(message.question.title)) {
        blocks.push(text(message.question.title));
      }
    } else if (softPending && view.pendingQuestion) {
      blocks.push({ type: "question", question: mobileQuestion(view.pendingQuestion) });
    }
    const intent = message.kind === "search" ? message.intent : null;
    let instead: string | null = catalogInstead && !aligned ? RESEARCH_COPY.catalogInstead : null;
    if (run && !(catalogInstead && intent)) {
      blocks.push(...researchBlocks(run, message.kind === "notice"));
      const finished = run.status !== "queued" && run.status !== "running";
      if (finished && run.texts.length > 0 && run.report?.showProducts !== false) {
        const products = await researchProductBlocks(db, run);
        blocks.push(...products);
        if (products.length === 0) instead = RESEARCH_COPY.unlisted;
      }
      if (finished) blocks.push(...researchStepsBlock(run), ...sourcesBlock(run));
    }
    if (instead && intent) blocks.push(text(instead));
    if (message.kind !== "clarify") {
      if (message.kind === "search" && message.intent && (!answering || instead) && !softPending) {
        const userSeqs = messages.filter((m) => m.role === "user" && m.seq < message.seq - 1);
        blocks.push(
          ...(await searchBlocks(db, {
            replaced,
            conversationId: view.id,
            message,
            intent: message.intent,
            latest: message.seq === latestSearchSeq,
            userQuery: queryAt(message.seq),
            earlierQueries: userSeqs
              .map((m) => m.content)
              .reverse()
              .slice(0, 4),
            awaitingReply: view.awaitingReply,
            userId: user.id,
            imageTurn: isImageTurn(messages.filter((m) => m.seq < message.seq)),
            archived: messages.some((m) => m.role === "user" && m.seq > message.seq),
          })),
        );
        const row = blocks.findIndex((block) => block.type === "timeline");
        if (row > introAt) blocks.splice(introAt, 0, ...blocks.splice(row, 1));
        if (message.suggestions?.length && message.seq === lastSeq) {
          blocks.push({
            type: "notes",
            lines: [`İstersen şunlarla daraltabilirsin: ${message.suggestions.join(", ")}`],
          });
        }
      }
      const cards = answerCards.get(message.seq);
      if (cards && cards.length > 0) {
        blocks.push({
          type: "products",
          heading: CHAT_COPY.answerProducts,
          products: mobileProducts(cards),
        });
        const comparison = isSafeCompareEnabled()
          ? buildComparisonView(cards, queryAt(message.seq) ?? "")
          : null;
        if (comparison) blocks.push(comparisonBlock(comparison, []));
      }
      if (message.live) blocks.push(...(await liveBlocks(view.id, message.live)));
      if (plan.linkVisible || !aligned) {
        const viewerId = message.seq === latestLinkSeq ? user.id : null;
        const researched = aligned && plan.linkResearched;
        blocks.push(...(await linkBlocks(db, view.id, message, viewerId, researched)));
      }
      if (message.guestSearch) {
        const { parsed } = await resolveGuestSearch(
          db,
          message.guestSearch.query,
          decodeInputs(message.guestSearch.steps),
        );
        const items = parsed ? await searchGuestItems(db, parsed) : [];
        if (items.length > 0) {
          blocks.push({ type: "products", heading: null, products: mobileProducts(items) });
        }
      }
    }
    out.push({ id: message.id, seq: message.seq, role: "assistant", blocks });
  }
  return { id: view.id, title: view.title, awaitingReply: view.awaitingReply, messages: out };
}
