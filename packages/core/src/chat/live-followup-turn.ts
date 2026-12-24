/**
 * Harici (canlı internet) sonuçlar için sohbet içi takip turu (karar 0322/0324): "ilk ikisini karşılaştır",
 * "hangisini almalıyım", "siyah olanları göster", "3000 TL altında olsun". Model ÇAĞRILMAZ ve sağlayıcıya (SerpApi)
 * HİÇ gidilmez: yalnız oturum deposundaki kartlar okunur. Veri yetersizse otomatik canlı arama BAŞLATILMAZ; kullanıcıya
 * yeniden aramayı kendisinin isteyebileceği söylenir.
 *
 * Saklama (karar 0323): sohbet mesajına (`chat_message.content/payload`) ürün başlığı, fiyat ya da mağaza YAZILMAZ; içerik
 * (karşılaştırma satırları, fiyat özeti) oturum deposunda `chatlive:<sohbet>:e:<kimlik>` kaydındadır ve görünümün KALAN ömrüyle
 * yazılır (30 dk mutlak sınırı uzatmaz). Süre dolunca eski sonuçlar güncelmiş gibi kullanılmaz: dürüstçe "süresi doldu" denir.
 */
import { createHash, randomBytes } from "node:crypto";
import type {
  ChatLiveFilter,
  ChatLiveFollow,
  ChatLivePayload,
  LiveFollowOutcome,
  LiveTurnDeps,
  LiveTurnMessage,
  LiveTurnPlan,
} from "./live-chat.ts";
import {
  type AdvisorInput,
  isChatLiveEnabledFor,
  type LiveSessionStore,
  liveEvidenceOf,
  loadLiveChatCards,
} from "./live-chat.ts";
import {
  buildLiveAdviceFacts,
  buildLiveComparison,
  type CompareSource,
  classifyLiveFollowUp,
  compareSourceToEvidenceInput,
  filterLiveCards,
  type LiveAdviceFacts,
  type LiveComparison,
  type LiveFollowUp,
  resolveCompareSources,
} from "./live-followup.ts";

// ---------------------------------------------------------------------------
// Oturum kaydı (içerik)
// ---------------------------------------------------------------------------

export type LiveEntry =
  | {
      kind: "compare";
      exp: number;
      comparison: LiveComparison;
      /** Yalnız değerlendirme istendiyse: modele gidecek kanıt ve soru; doğrulanmış çıktı `ai`. */
      items?: AdvisorInput[];
      query?: string;
      ai?: unknown | null;
    }
  | {
      kind: "advice";
      exp: number;
      focus: "price" | "choice";
      facts: LiveAdviceFacts;
      /** Modele gidecek kanıt (başlık, mağaza, listedeki fiyat); yalnız oturum kaydında. */
      items: AdvisorInput[];
      /** Kullanıcının takip mesajı (oturum kaydında; veritabanı mesajı zaten saklar). */
      query: string;
      /** Yapay zekâ değerlendirmesi (yalnız `CHAT_LIVE_ADVISOR` açık ve kullanıcı isteyince); yoksa `null`. */
      ai: unknown | null;
    };

const ENTRY_ID_RE = /^[0-9a-f]{12}$/;
export const entryKey = (conversationId: string, id: string): string =>
  `chatlive:${conversationId}:e:${id}`;

export async function readLiveEntry(
  store: LiveSessionStore,
  conversationId: string,
  id: string,
  now: number = Date.now(),
): Promise<LiveEntry | null> {
  if (!ENTRY_ID_RE.test(id)) return null;
  const raw = await store.get(entryKey(conversationId, id)).catch(() => null);
  if (raw === null) return null;
  try {
    const entry = JSON.parse(raw) as LiveEntry;
    return typeof entry.exp === "number" && entry.exp > now ? entry : null;
  } catch {
    return null;
  }
}

/** Kaydı görünümün KALAN ömrüyle yazar; süre dolmuşsa yazmaz. */
export async function writeLiveEntry(
  store: LiveSessionStore,
  conversationId: string,
  id: string,
  entry: LiveEntry,
  now: number = Date.now(),
): Promise<boolean> {
  const remaining = Math.floor((entry.exp - now) / 1000);
  if (remaining <= 0) return false;
  await store.put(entryKey(conversationId, id), JSON.stringify(entry), remaining);
  return true;
}

// ---------------------------------------------------------------------------
// Bağlam: hangi görünüm etkin?
// ---------------------------------------------------------------------------

export interface LiveViews {
  /** Son kart görünümü (süzgeçli olabilir): karşılaştırma/değerlendirme bunun üzerinde çalışır. */
  active: ChatLivePayload;
  /** En yakın ASIL arama sonucu: yeni süzgeç buna uygulanır (süzgeçler birikir). */
  base: ChatLivePayload;
}

/**
 * Takip mesajının bağlamı: sohbetin SON asistan bloğu internet sonucu (ya da onun takibi) olmalıdır. Araya katalog
 * araması, netleştirme sorusu ya da başka bir asistan mesajı girdiyse bağlam KATALOGDADIR ve burası `null` döner:
 * eski internet sonucu sessizce geri çağrılmaz.
 */
export function findLiveViews(messages: readonly LiveTurnMessage[]): LiveViews | null {
  let active: ChatLivePayload | null = null;
  for (let i = messages.length - 2; i >= 0; i--) {
    const message = messages[i];
    if (message?.role !== "assistant") continue;
    const live = message.live;
    if (!live) return null;
    if (live.follow) continue;
    // Yalnız alternatif model bulunan arama (ana sonuç yok) da bağlamdır: "alternatif modelleri göster" için.
    if (live.status !== "ok" && !(live.status === "empty" && (live.alt?.length ?? 0) > 0)) {
      return null;
    }
    if (live.refs.length === 0 && (live.alt?.length ?? 0) === 0) return null;
    if (active === null) active = live;
    if (live.view !== "filtered") return { active, base: live };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Dürüst metinler (ürün başlığı/fiyat İÇERMEZ: mesaj veritabanına yazılır)
// ---------------------------------------------------------------------------

const REASK =
  "İstersen internette yeniden aramamı söyleyebilirsin; kendiliğimden yeni arama başlatmıyorum.";

function aiNote(ai: "done" | "unavailable" | undefined): string {
  if (ai === "done")
    return " Yapay zekâ değerlendirmesi de aşağıda; yalnız bu bilgilere dayanıyor.";
  if (ai === "unavailable") {
    return " Yapay zekâ değerlendirmesi şu an hazırlanamadı; yalnız doğrulanabilir bilgileri gösteriyorum.";
  }
  return "";
}

export function followCopy(
  kind: LiveFollowUp["kind"],
  outcome: LiveFollowOutcome,
  extra: {
    shown?: number;
    of?: number;
    colorUnknown?: number;
    priceUnknown?: number;
    ai?: "done" | "unavailable" | undefined;
  } = {},
): string {
  switch (outcome) {
    case "expired":
      return `Bu internet sonuçlarının süresi doldu; eski ürün ve fiyatları güncelmiş gibi kullanmıyorum. ${REASK}`;
    case "need_refs":
      return kind === "compare"
        ? 'Hangi ürünleri karşılaştırayım? Örneğin "ilk ikisini karşılaştır" ya da "1. ile 3. ürünü karşılaştır" yazabilirsin.'
        : "Hangi ürünü kastettiğini anlayamadım.";
    case "no_catalog":
      return "Karşılaştırmak istediğin katalog ürününü bulamadım. Önce katalogdaki sonuçları gösterir misin ya da internetteki ürünleri sırayla belirtir misin?";
    case "out_of_range":
      return "Belirttiğin sıradaki ürün bu görünümde yok. Görünümdeki ürünlerin sırasına göre tekrar yazar mısın?";
    case "too_many":
      return "En fazla üç ürünü karşılaştırabilirim. Hangilerini seçelim?";
    case "empty":
      return kind === "filter"
        ? `Bu görünümdeki ürünlerden hiçbiri bu koşula uymadı${extra.colorUnknown ? `; ${extra.colorUnknown} üründe renk bilgisi başlıkta yok, bu yüzden eşleştirilemedi` : ""}. ${REASK}`
        : "Gösterecek ürün kalmadı.";
    case "ok":
      if (kind === "compare") {
        return `Seçtiğin ürünleri karşılaştırdım. Bilgiler yalnız başlık, mağaza ve listedeki fiyata dayanıyor; fiyatlar doğrulanmadı.${aiNote(extra.ai)}`;
      }
      if (kind === "advice") {
        return `Elimdeki bilgilerle yapabildiğim değerlendirme aşağıda: teknik özellik olmadığı için bir ürünü en iyi ilan etmiyorum, yalnız doğrulanabilir farkları gösteriyorum.${aiNote(extra.ai)}`;
      }
      return `Süzgeci uyguladım: ${extra.shown ?? 0} üründen ${extra.of ?? 0} tanesi kaldı.${extra.colorUnknown ? ` ${extra.colorUnknown} üründe renk bilgisi başlıkta olmadığı için dışarıda kaldı.` : ""}${extra.priceUnknown ? ` ${extra.priceUnknown} ürünün fiyatı doğrulanamadığı için dışarıda kaldı.` : ""}`;
  }
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------

/** Satır içi değerlendirme: tur başına EN FAZLA bir çağrı (mevcut danışman altyapısı; bkz. `live-advisor.ts`). */
export type RunLiveAdvisor = (entryId: string) => Promise<{ status: string }>;

export interface LiveFollowDeps extends LiveTurnDeps {
  /** Verilmezse model çağrılmaz (yalnız modelsiz olgu özeti). */
  runAdvisor?: RunLiveAdvisor;
  /** Mevcut katalog sonuç görünümündeki ürünler (kaynak: katalog); yalnız "katalogdaki ilk" gibi göndermelerde çağrılır. */
  catalogSources?: () => Promise<CompareSource[]>;
}

export interface LiveFollowInput {
  userId: number;
  conversationId: string;
  messages: readonly LiveTurnMessage[];
}

const newEntryId = (): string => randomBytes(6).toString("hex");

const keyOf = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

function plan(
  content: string,
  base: ChatLivePayload,
  extra: Partial<ChatLivePayload>,
  requestKey: string,
): LiveTurnPlan {
  const live: ChatLivePayload = {
    v: 1,
    requestKey,
    status: "ok",
    query: base.query,
    refs: [],
    shown: 0,
    found: base.found,
    expiresAt: base.expiresAt,
    ...extra,
  };
  return { content, live };
}

const followBlock = (
  kind: ChatLiveFollow["kind"],
  outcome: LiveFollowOutcome,
  rest: Partial<Omit<ChatLiveFollow, "kind" | "outcome">> = {},
): ChatLiveFollow => ({
  kind,
  outcome,
  entry: null,
  refs: [],
  catalogIds: [],
  ...rest,
});

/**
 * Mesaj harici sonuçlara yönelik bir takipse planı üretir; değilse `null` (normal sohbet akışı sürer). Sağlayıcıya ve
 * modele GİDİLMEZ.
 */
export async function planLiveFollowUp(
  input: LiveFollowInput,
  deps: LiveFollowDeps = {},
): Promise<LiveTurnPlan | null> {
  const env = deps.env ?? process.env;
  if (!isChatLiveEnabledFor(input.userId, env)) return null;
  const last = input.messages.at(-1);
  if (last?.role !== "user") return null;
  const follow = classifyLiveFollowUp(last.content);
  if (follow === null) return null;
  const views = findLiveViews(input.messages);
  if (views === null) return null;

  const now = (deps.now ?? (() => new Date()))().getTime();
  const requestKey = keyOf(`${follow.kind}:${last.content}:${input.messages.length}`);
  const expiresAt = Date.parse(views.base.expiresAt ?? "");
  const expiredPlan = () =>
    plan(
      followCopy(follow.kind, "expired"),
      views.base,
      // "alternatives" süresi dolduğunda da asıl görünümün takip bloğu "süzgeç" türünde yazılır (ayrı tür gerekmez).
      { follow: followBlock(follow.kind === "alternatives" ? "filter" : follow.kind, "expired") },
      requestKey,
    );
  if (Number.isNaN(expiresAt) || expiresAt <= now) return expiredPlan();
  const store = deps.store;
  if (!store) return expiredPlan();

  // --- alternatif modeller: oturumdaki ayrı kartlar; yeni arama YOK, süzgeç/ana görünüm bozulmaz
  if (follow.kind === "alternatives") {
    const altRefs = views.base.alt ?? [];
    if (altRefs.length === 0) {
      return plan(
        "Bu aramada ana sonuçtan farklı bir model ya da varyant ayırmadım; gösterecek alternatif yok.",
        views.base,
        {},
        requestKey,
      );
    }
    const altCards = await loadLiveChatCards(store, input.conversationId, altRefs);
    if (altCards.state === "expired") return expiredPlan();
    return plan(
      `Aradığın modelden farklı ${altCards.cards.length} model ya da varyantı ayrıca gösteriyorum. Bunlar aradığın ürün değil, alternatiftir; fiyatlar mağaza listesinden alındı ve doğrulanmadı.`,
      views.base,
      {
        view: "filtered",
        filter: { colors: [], minTl: null, maxTl: null },
        refs: altCards.cards.map((c) => c.ref),
        shown: altCards.cards.length,
      },
      requestKey,
    );
  }

  const activeCards = await loadLiveChatCards(store, input.conversationId, views.active.refs);
  if (activeCards.state === "expired") return expiredPlan();

  // --- süzgeç: asıl sonuç görünümüne birikerek uygulanır; yeni arama YOK
  if (follow.kind === "filter") {
    const baseCards = await loadLiveChatCards(store, input.conversationId, views.base.refs);
    if (baseCards.state === "expired") return expiredPlan();
    const merged: ChatLiveFilter = {
      colors: follow.colors.length > 0 ? follow.colors : (views.active.filter?.colors ?? []),
      minTl: follow.minTl ?? views.active.filter?.minTl ?? null,
      maxTl: follow.maxTl ?? views.active.filter?.maxTl ?? null,
    };
    const out = filterLiveCards(baseCards.cards, merged);
    if (out.kept.length === 0) {
      return plan(
        followCopy("filter", "empty", { colorUnknown: out.colorUnknown }),
        views.base,
        { follow: followBlock("filter", "empty") },
        requestKey,
      );
    }
    return plan(
      followCopy("filter", "ok", {
        shown: baseCards.cards.length,
        of: out.kept.length,
        colorUnknown: out.colorUnknown,
        priceUnknown: out.priceUnknown,
      }),
      views.base,
      {
        view: "filtered",
        filter: merged,
        refs: out.kept.map((c) => c.ref),
        shown: out.kept.length,
      },
      requestKey,
    );
  }

  // Satır içi değerlendirme (model): yalnız istenirse ve enjekte edilmişse; hata/kapalı/tavan -> modelsiz özet kalır.
  const evaluate = async (id: string): Promise<"done" | "unavailable"> => {
    if (!deps.runAdvisor) return "unavailable";
    try {
      return (await deps.runAdvisor(id)).status === "done" ? "done" : "unavailable";
    } catch {
      return "unavailable";
    }
  };

  // --- değerlendirme: fiyat sorusu modelsiz; "hangisini almalıyım" mevcut danışmana gider
  if (follow.kind === "advice") {
    const facts = buildLiveAdviceFacts(activeCards.cards);
    const wantsModel = follow.focus === "choice";
    let items: AdvisorInput[] = activeCards.cards.map(liveEvidenceOf);
    if (wantsModel && follow.includeCatalog && deps.catalogSources) {
      const catalog = await deps.catalogSources().catch(() => []);
      items = [...catalog.slice(0, 3).map(compareSourceToEvidenceInput), ...items];
    }
    const id = newEntryId();
    const ok = await writeLiveEntry(
      store,
      input.conversationId,
      id,
      {
        kind: "advice",
        exp: expiresAt,
        focus: follow.focus,
        facts,
        items,
        query: last.content.slice(0, 300),
        ai: null,
      },
      now,
    ).catch(() => false);
    if (!ok) return expiredPlan();
    const ai = wantsModel ? await evaluate(id) : undefined;
    return plan(
      followCopy("advice", "ok", { ai }),
      views.base,
      {
        follow: followBlock("advice", "ok", {
          entry: id,
          refs: activeCards.cards.map((c) => c.ref),
          catalogIds: items.flatMap((i) => (i.source === "catalog" ? [i.productId] : [])),
          focus: follow.focus,
          ...(ai ? { ai } : {}),
        }),
      },
      requestKey,
    );
  }

  // --- karşılaştırma (olgular modelsiz; "değerlendir/öner" eklenmişse danışman)
  const needsCatalog = follow.specs.some((s) => s.scope === "catalog");
  const catalog =
    needsCatalog && deps.catalogSources ? await deps.catalogSources().catch(() => []) : [];
  const resolved = resolveCompareSources(follow, activeCards.cards, catalog);
  if (!resolved.ok) {
    return plan(
      followCopy("compare", resolved.reason),
      views.base,
      { follow: followBlock("compare", resolved.reason) },
      requestKey,
    );
  }
  const comparison = buildLiveComparison(resolved.sources);
  if (comparison === null) {
    return plan(
      followCopy("compare", "need_refs"),
      views.base,
      { follow: followBlock("compare", "need_refs") },
      requestKey,
    );
  }
  const id = newEntryId();
  const written = await writeLiveEntry(
    store,
    input.conversationId,
    id,
    {
      kind: "compare",
      exp: expiresAt,
      comparison,
      ...(follow.evaluate
        ? {
            items: resolved.sources.map(compareSourceToEvidenceInput),
            query: last.content.slice(0, 300),
            ai: null,
          }
        : {}),
    },
    now,
  ).catch(() => false);
  if (!written) return expiredPlan();
  const ai = follow.evaluate ? await evaluate(id) : undefined;
  return plan(
    followCopy("compare", "ok", { ai }),
    views.base,
    {
      follow: followBlock("compare", "ok", {
        entry: id,
        refs: resolved.sources.flatMap((s) => (s.id.kind === "live" ? [s.id.ref] : [])),
        catalogIds: resolved.sources.flatMap((s) =>
          s.id.kind === "catalog" ? [s.id.productId] : [],
        ),
        ...(ai ? { ai } : {}),
      }),
    },
    requestKey,
  );
}
