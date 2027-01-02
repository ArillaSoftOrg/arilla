/**
 * Keşfet, Trendler, Kütüphane, ürün ayrıntısı, mağaza çıkışı. Web sayfalarıyla aynı core
 * okumaları; yeni sıralama ya da öneri kuralı yoktur.
 */
import {
  buildProductOfferView,
  classifyClickRequest,
  consumeLiveExit,
  defaultLiveSessionStore,
  findAlternatives,
  formatMinorWithCurrency,
  getConsents,
  getDiscoverySlots,
  getHomepageProducts,
  getPersonalizedDiscovery,
  getProductGallery,
  getProductOfferData,
  getPublicTrendsPage,
  getTrendBySlug,
  hasLibraryConsent,
  isKnownOutOfStock,
  istanbulToday,
  listLibrary,
  listSavedItems,
  listSavedProductIds,
  type MobileDiscover,
  type MobileOffer,
  type MobileProductDetail,
  normalizeClickSurface,
  OfferNotFoundError,
  recordActivity,
  recordClick,
  recordProductView,
  removeLibraryItem,
  removeSavedItem,
  resolveProductSlug,
  SAVED_LOOKUP_LIMIT,
  type SessionUser,
  saveItem,
  todaySlotDate,
} from "@arilla/core";
import { newAnonymousSessionId, validAnonymousSessionId } from "@arilla/core/anonymous-session";
import { getDatabase } from "@arilla/db";
import { formatTRY } from "@arilla/ui";
import { presentOffers, readSelectedVariant } from "../../../../lib/offer-presentation.ts";
import { presentPriceHistory } from "../../../../lib/price-history-presentation.ts";
import { fail, json, notFound, readJson } from "./http.ts";
import { toMobileOfferView } from "./offer-view.ts";
import { type CardInput, mobileProducts } from "./products.ts";
import { isPersonalized } from "./settings.ts";

/** "Kişiselleştirilmiş öneriler" kapalıysa bölüm hiç hesaplanmaz (karar 0350). */
async function personalSection(userId: number, day: string) {
  const db = getDatabase();
  const consents = await getConsents(db, userId);
  if (!isPersonalized(consents)) return [];
  return getPersonalizedDiscovery(db, userId, day, 12, {
    includeHistory: consents.browsing_history,
  });
}

export async function discover(user: SessionUser | null): Promise<Response> {
  const db = getDatabase();
  const day = todaySlotDate();
  const [slots, personal] = await Promise.all([
    getDiscoverySlots(db, day),
    user ? personalSection(user.id, day) : [],
  ]);
  const curated = slots.filter((item) => item.source === "curated");
  const organic = slots.filter((item) => item.source === "organic");
  const fallback =
    curated.length === 0 && organic.length === 0 ? await getHomepageProducts(db, day, 20) : [];
  // Aynı ürün birden çok yuvada olabilir; görselsiz satır web gibi gösterilmez.
  const cards = (rows: readonly CardInput[]) =>
    mobileProducts([
      ...new Map(
        rows.filter((row) => row.primaryImageUrl !== null).map((row) => [row.productId, row]),
      ).values(),
    ]);
  // Seçilmiş içerik "kullanıcıların bulduğu" altında gösterilmez (kural 11).
  const result: MobileDiscover = {
    sections: [
      { key: "personal", title: "Sana özel", products: cards(personal) },
      {
        key: "curated",
        title: "Bugün öne çıkanlar",
        products: cards(curated.length > 0 ? curated : fallback),
      },
      { key: "organic", title: "Kullanıcıların bulduğu", products: cards(organic) },
    ].filter((section) => section.products.length > 0),
  };
  return json(result);
}

export async function trends(): Promise<Response> {
  const page = await getPublicTrendsPage(getDatabase());
  return json({
    trends: page.trends.map((t) => ({
      slug: t.slug,
      title: t.title,
      description: t.description,
      imageUrl: t.heroImageUrl,
    })),
  });
}

export async function trendDetail(slug: string): Promise<Response> {
  const detail = await getTrendBySlug(getDatabase(), slug);
  if (!detail) return notFound();
  const { trend, products } = detail;
  return json({
    trend: {
      slug: trend.slug,
      title: trend.title,
      description: trend.description,
      imageUrl: trend.heroImageUrl,
    },
    products: mobileProducts(products),
  });
}

export async function library(request: Request, user: SessionUser): Promise<Response> {
  const cursor = new URL(request.url).searchParams.get("cursor");
  const db = getDatabase();
  const [saved, page, consent] = await Promise.all([
    cursor ? [] : listSavedItems(db, user.id),
    listLibrary(db, user.id, { cursor: cursor && cursor.length <= 64 ? cursor : null }),
    hasLibraryConsent(db, user.id),
  ]);
  return json({
    saved: mobileProducts(saved),
    consent,
    nextCursor: page.nextCursor,
    products: mobileProducts(
      page.items.map((item) => ({ ...item, minPrice: item.inStock ? item.minPrice : null })),
    ),
  });
}

/** Kartlardaki kalp durumu: sorulan kimliklerden kayıtlı olanlar; tek okuma, yazma yok. */
export async function savedIds(request: Request, user: SessionUser): Promise<Response> {
  const ids = (new URL(request.url).searchParams.get("ids") ?? "")
    .split(",")
    .map(Number)
    .filter((id) => Number.isSafeInteger(id) && id > 0);
  if (ids.length === 0 || ids.length > SAVED_LOOKUP_LIMIT) return fail(400, "invalid_input");
  return json({ ids: await listSavedProductIds(getDatabase(), user.id, ids) });
}

export async function removeFromLibrary(user: SessionUser, productId: string): Promise<Response> {
  const id = Number(productId);
  if (!Number.isInteger(id) || id < 1) return fail(400, "invalid_input");
  const db = getDatabase();
  await Promise.all([
    removeSavedItem(db, { userId: user.id, productId: id }),
    removeLibraryItem(db, user.id, id),
  ]);
  return json({ status: "removed" });
}

export async function save(request: Request, user: SessionUser): Promise<Response> {
  const id = Number((await readJson(request))?.productId);
  if (!Number.isInteger(id) || id < 1) return fail(400, "invalid_input");
  const result = await saveItem(getDatabase(), { userId: user.id, productId: id });
  return json({ status: result.created ? "saved" : "already_exists" });
}

export async function productDetail(
  slug: string,
  user: SessionUser | null,
  boyut: string | null = null,
): Promise<Response> {
  const requestedVariant = readSelectedVariant(boyut);
  const db = getDatabase();
  const resolution = await resolveProductSlug(db, slug);
  if (resolution.status === "redirect") {
    return productDetail(resolution.canonicalSlug, user, requestedVariant);
  }
  if (resolution.status !== "found") return notFound();
  const product = resolution.product;
  // Teklif, fiyat, stok, kargo, kur ve varyant: web ürün sayfasıyla aynı okuma ve kurallar.
  const [offerData, alternatives, gallery] = await Promise.all([
    getProductOfferData(db, product.productId, requestedVariant),
    findAlternatives(db, product.productId),
    getProductGallery(db, product.productId, product.primaryImageUrl),
    // Web ürün sayfasıyla aynı: rıza core'da denetlenir, hata sayfayı bozmaz.
    user
      ? recordProductView(db, { userId: user.id, productId: product.productId }).catch((error) => {
          console.error("[mobil] view failed", error instanceof Error ? error.name : "unknown");
        })
      : null,
  ]);
  const now = new Date();
  const offerView = buildProductOfferView(offerData, now);
  const presented = presentOffers(offerData, offerView, {
    priceUpdatedAt: product.priceUpdatedAt,
    now,
  });
  const { merchantOffers, foreignOffers } = offerData;
  // `offers` dağıtılmış eski uygulama içindir (yalnız ekleme, karar 0390).
  const offers: MobileOffer[] = [
    ...merchantOffers.map((offer) => ({
      offerId: offer.offerId,
      merchant: offer.merchantName,
      price: formatTRY(offer.effectiveTotal),
      // Bilinmeyen stok "Stokta yok" diye gösterilmez (karar 0130).
      inStock: !isKnownOutOfStock(offer),
    })),
    ...foreignOffers.map((offer) => ({
      offerId: offer.offerId,
      merchant: offer.merchantName,
      // Karar 0121: yurt dışı teklif kendi para birimiyle gösterilir.
      price: formatMinorWithCurrency(offer.priceMinor, offer.currency),
      inStock: true,
    })),
  ];
  const [card] = mobileProducts([
    {
      productId: product.productId,
      slug: product.slug,
      title: product.title,
      primaryImageUrl: product.primaryImageUrl,
      brandName: product.brandName,
      minPrice: merchantOffers[0]?.effectiveTotal ?? null,
      offerCount: offers.length,
    },
  ]);
  if (!card) return notFound();
  const { headline } = presented;
  // Başlıktaki fiyat web sayfasının başlık fiyatıdır; kart kuralı yalnız fiyat yoksa kalır.
  // Boyut seçilmemişken eski uygulama etiket göstermez: tutar "…'den" diye verilir.
  const headerPrice =
    headline.style === "none"
      ? card.price
      : headline.style === "block" && presented.variantPicker
        ? `${headline.price}'den`
        : headline.price;
  const result: MobileProductDetail = {
    product: { ...card, price: headerPrice },
    images: gallery.images.map((image) => image.url),
    offers,
    updatedAt: null,
    alternatives: mobileProducts(alternatives.slice(0, 8) as unknown as CardInput[]),
    webPath: `/urun/${product.slug}`,
    offerView: toMobileOfferView(presented),
    // Yalnız mağaza gözlemleri: web'in piyasa (Cimri) serisi mobile gönderilmez (karar 0416).
    priceHistory: {
      title: "Fiyat geçmişi",
      chart:
        offerView.history.points.length > 0
          ? presentPriceHistory({
              points: offerView.history.points,
              currency: offerView.history.currency,
              today: istanbulToday(now),
              horizonDays: offerView.history.horizonDays,
              unverified: offerView.history.unverified,
              coverageNote: presented.history.coverageNote,
            })
          : null,
      emptyMessage: presented.history.emptyMessage,
    },
  };
  return json(result);
}

/**
 * Mağazaya çıkış (CLAUDE.md kural 8): önce tıklama kaydı, sonra adres. Kayıt yazılamazsa adres
 * dönmez. Kanal `api`; davranışsal analitik yalnız hesap rızasıyla (`recordActivity`).
 */
export async function exit(request: Request, user: SessionUser | null): Promise<Response> {
  if (classifyClickRequest(request) !== "human") return fail(400, "invalid_input");
  const body = await readJson(request);
  if (!body) return fail(400, "invalid_input");
  const sessionId =
    validAnonymousSessionId(request.headers.get("x-session-id") ?? undefined) ??
    newAnonymousSessionId();
  const db = getDatabase();
  if (typeof body.goPath === "string") {
    const match = /^\/git\/x\/([0-9a-f-]{36})\/([A-Za-z0-9_-]{8,128})$/.exec(body.goPath);
    if (!user || !match?.[1] || !match[2]) return notFound();
    const result = await consumeLiveExit(
      db,
      { conversationId: match[1], token: match[2], userId: user.id, sessionId },
      { store: defaultLiveSessionStore() },
    );
    if (result.status === "ok") return json({ url: result.url });
    return fail(result.status === "record_failed" ? 503 : 410, result.status);
  }
  const offerId = Number(body.offerId);
  if (!Number.isInteger(offerId) || offerId < 1) return fail(400, "invalid_input");
  try {
    const { redirectUrl, clickId, deduplicated } = await recordClick(db, {
      offerId,
      sessionId,
      channel: "api",
      surface: normalizeClickSurface(typeof body.surface === "string" ? body.surface : null),
      resultPosition: null,
      userId: user?.id ?? null,
    });
    if (user && !deduplicated) {
      try {
        await recordActivity(db, {
          userId: user.id,
          cookieConsent: null,
          event: { kind: "merchant_exit", offerId, clickId },
        });
      } catch (error) {
        console.error("[mobil] activity failed", error instanceof Error ? error.name : "unknown");
      }
    }
    return json({ url: new URL(redirectUrl).toString() });
  } catch (error) {
    if (error instanceof OfferNotFoundError) return notFound();
    throw error;
  }
}
