/**
 * Sohbette ikinci el ilan araması, kapalı pilot (docs/decisions/0342). Model çağrılmaz. Sonuçlar katalog verisi
 * DEĞİLDİR: veritabanına yazılmaz, yalnız ≤ 30 dk oturum kaydında tutulur (karar 0323 ile aynı desen); mesaj yükü
 * opak referans taşır. Çıkış yalnız `/git/x/...` yolundandır ve `external_click` yazar.
 */
import type { Database } from "@arilla/db";
import { isLiveShoppingEnabled } from "../web-search/live-config.ts";
import { searchListingRows } from "../web-search/live-service.ts";
import type { LiveProductId } from "../web-search/live-types.ts";
import {
  asksSecondHand,
  interleave,
  isSecondHandEnabledFor,
  LISTING_PLATFORMS,
  listingCategory,
  platformsFor,
  toListings,
} from "../web-search/secondhand.ts";
import { namesProduct, refersBack, resolveListingTarget } from "./listing-reference.ts";
import {
  canSearchLiveProducts,
  isChatLiveEnabled,
  isLiveChatRef,
  LIVE_CHAT_CONVERSATION_CAP,
  LIVE_CHAT_MAX_CARDS,
  type LiveChatCard,
  type LiveChatStatus,
  type LiveTurnDeps,
  type LiveTurnInput,
  type LiveTurnPlan,
  liveChatCopy,
  liveChatRef,
  liveChatTtlSeconds,
  liveRequestKey,
  type StoredProduct,
  storeKey,
} from "./live-chat.ts";
import { intentSearchText } from "./search-adapter.ts";

/** Karar 0344: ikinci el pilotu bu hesapta şu an gerçekten kullanılabilir mi. */
export function canSearchSecondHand(
  userId: number,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return canSearchLiveProducts(userId, env) && isSecondHandEnabledFor(userId, env);
}

export async function planSecondHandTurn(
  db: Database,
  input: LiveTurnInput,
  deps: LiveTurnDeps = {},
): Promise<LiveTurnPlan | null> {
  const env = deps.env ?? process.env;
  if (!isChatLiveEnabled(env) || !isSecondHandEnabledFor(input.userId, env)) return null;
  const last = input.messages.at(-1);
  if (last?.role !== "user") return null;
  // Karar 0344: kalıp mesajda yoksa ama model ikinci el istendiğini bildirdiyse ürün niyetten alınır.
  const phrased = asksSecondHand(last.content);
  // "Hangi ürün?" sorumuza ürün adıyla verilen cevap da ilan aramasıdır.
  const previous = [...input.messages].reverse().find((m) => m.role === "assistant");
  const answering =
    previous?.live?.kind === "secondhand" &&
    previous.live.status === "no_context" &&
    namesProduct(last.content);
  if (!phrased && !input.requested && !answering) return null;

  const referential = refersBack(last.content);
  const target = await resolveListingTarget({
    // Kalıp yoksa mesajın sözcükleri ürün sayılmaz; yalnız gönderme bilgisi korunur.
    message: phrased || answering ? last.content : referential ? "bunun" : "",
    intentTexts: (referential
      ? [input.previousIntent, input.intent]
      : [input.intent, input.previousIntent]
    ).flatMap((intent) => (intent ? [intentSearchText(intent)] : [])),
    shown: input.shown ?? (async () => []),
  });
  // Ürün de gönderme de yoksa normal sohbet sorsun ("ikinci el bir şeyler").
  if (target.status === "none" && !referential) return null;
  const product = target.status === "product" ? target.product : "";
  const requestKey = liveRequestKey(`secondhand ${product}`, null, null);

  const make = (
    status: LiveChatStatus,
    content: string,
    extra: Partial<LiveTurnPlan["live"]> = {},
  ): LiveTurnPlan => ({
    content,
    live: {
      v: 1,
      kind: "secondhand",
      requestKey,
      status,
      query: product.slice(0, 120),
      refs: [],
      shown: 0,
      found: 0,
      expiresAt: null,
      ...extra,
    },
  });

  if (target.status !== "product") {
    // Yanlış ürünün ilanı gösterilmez; kullanıcıya sorulur.
    const examples =
      target.status === "ambiguous" && target.options.length > 0
        ? ` Örneğin: ${target.options.join(", ")}.`
        : "";
    return make(
      "no_context",
      `Hangi ürünün ikinci el ilanlarını göstereyim? Marka ve modelini yazar mısın?${examples}`,
    );
  }
  if (!isLiveShoppingEnabled(env)) return make("disabled", liveChatCopy("disabled", 0, 0));
  const prior = input.messages.flatMap((m) => (m.live?.kind === "secondhand" ? [m.live] : []));
  const same = prior.find((p) => p.requestKey === requestKey && p.status === "ok");
  if (same) {
    return make("already_requested", "Bu ilan aramasını az önce yaptım; sonuçlar aşağıda.", {
      refs: same.refs,
      shown: same.shown,
      found: same.found,
      expiresAt: same.expiresAt,
    });
  }
  const done = prior.filter((p) => p.status === "ok" || p.status === "empty").length;
  if (done >= LIVE_CHAT_CONVERSATION_CAP) {
    return make("conversation_cap", liveChatCopy("conversation_cap", 0, 0));
  }
  const store = deps.store;
  if (!store) return make("unavailable", liveChatCopy("unavailable", 0, 0));

  const platforms = platformsFor(listingCategory(product));
  // Paralel: her site 1 kredi; bütçe ayırma atomik olduğu için tavan aşılamaz.
  const searched = await Promise.all(
    platforms.map(async (platform) => ({
      platform,
      out: await searchListingRows(
        db,
        { site: LISTING_PLATFORMS[platform].site, product },
        { userId: input.userId, ip: null },
        deps,
      ),
    })),
  );
  const groups = [];
  let failure: LiveChatStatus | null = null;
  let found = 0;
  for (const { platform, out } of searched) {
    if (out.status !== "ok" || out.rows === null) {
      failure = out.status === "ok" || out.status === "ineligible" ? "error" : out.status;
      continue;
    }
    found += out.rows.length;
    groups.push(toListings(platform, out.rows, product));
  }

  const listings = interleave(groups, LIVE_CHAT_MAX_CARDS);
  if (listings.length === 0) {
    if (failure !== null && groups.length === 0) {
      return make(failure, liveChatCopy(failure, 0, 0));
    }
    return make(
      "empty",
      `İlan sitelerinde "${product}" için doğrudan ilan bulamadım. Model adını biraz daha açık yazabilirsin.`,
      { found },
    );
  }

  const ttl = liveChatTtlSeconds(env);
  const now = (deps.now ?? (() => new Date()))().getTime();
  const refs: string[] = [];
  try {
    for (const listing of listings) {
      const ref = liveChatRef(input.conversationId, listing.url as LiveProductId);
      if (!isLiveChatRef(ref) || refs.includes(ref)) continue;
      const platform = LISTING_PLATFORMS[listing.platform].label;
      const card: LiveChatCard = {
        ref,
        source: "live_web",
        title: listing.title,
        sellers: [platform],
        offerCount: 1,
        priceKurus: listing.priceKurus,
        priceSeller: null,
        condition: null,
        priceTrust: "listed",
        fit: "fit",
        note: null,
        listing: { platform },
        ...(listing.imageUrl
          ? { imageSrc: `/api/sohbet/${input.conversationId}/canli-gorsel/${ref}` }
          : {}),
      };
      const stored: StoredProduct = {
        productId: listing.url,
        provider: "serpapi_google_shopping",
        exp: now + ttl * 1000,
        card,
        offers: [],
        ...(listing.imageUrl ? { imageUrl: listing.imageUrl } : {}),
        listing: { url: listing.url, platform, priceKurus: listing.priceKurus },
      };
      await store.put(storeKey(input.conversationId, ref, "p"), JSON.stringify(stored), ttl);
      refs.push(ref);
    }
  } catch {
    return make("unavailable", liveChatCopy("unavailable", 0, 0), { found });
  }
  const partial = failure !== null ? " Bazı siteler şu an aranamadı." : "";
  return make(
    "ok",
    `İlan sitelerinden ${refs.length} ilan buldum. İlanlar doğrulanmadı: yayında olup olmadığını ve fiyatını ilan sayfasında kontrol et.${partial}`,
    { refs, shown: refs.length, found, expiresAt: new Date(now + ttl * 1000).toISOString() },
  );
}
