/**
 * Sohbetteki link mesajının okuma tarafı (karar 0090). Yalnızca OKUR (+ hak
 * uzlaşması, `/ara/link` ile aynı koşullarda); model yok.
 *
 * Durum, `/ara/link`ün adres penceresiyle (24 sa önbellek) değil, mesajın
 * sakladığı `requestId` ile okunur: sayfa yenilemek başka bir isteğe takılmaz.
 */

import { type Database, linkResolutionRequest } from "@arilla/db";
import { eq } from "drizzle-orm";
import {
  findLinkSearchResults,
  IN_FLIGHT_TTL_MS,
  type LinkResultItem,
  type LinkSearchResults,
  type LinkSearchState,
  type LinkUrlHints,
  linkUrlHints,
  parseLinkSource,
  splitVariants,
} from "../discovery/index.ts";
import { reconcileLinkRequestCharge } from "../entitlement/reconcile.ts";
import { isRestrictedText } from "../safety/adult-content.ts";
import type { ChatLinkPayload } from "./link.ts";

export type ResolvedLinkState = Extract<LinkSearchState, { kind: "resolved" }>;

export type ChatLinkView =
  /** Worker henüz bitirmedi (2 dakikadan genç). */
  | { state: "pending" }
  /** `queued`/`processing` ve 2 dakikadan eski: worker yanıt vermedi. */
  | { state: "stale" }
  | { state: "failed"; errorCode: string }
  | {
      state: "resolved";
      linkState: ResolvedLinkState;
      /** Kaynak görseli embedding'e dönüşmedi: arama metinle yürüdü. */
      textOnly: boolean;
    };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `link.requestId` için güncel durum. Sorgu hiç açılmadıysa (`errorCode` var)
 * veritabanına gidilmez. Biten (resolved/failed) istekte bağlı arama hakkı,
 * `pollLinkSearchAction` ile AYNI koşulda (`reconcileLinkRequestCharge`, hata
 * yutulur) kesinleştirilir ya da iade edilir; takılı kalan iş için ayrı
 * bir iade çağrısı yoktur (günlük süpürme `reconcileStaleCharges` tamamlar).
 */
export async function getChatLinkView(
  db: Database,
  link: Pick<ChatLinkPayload, "requestId" | "errorCode">,
  now: Date = new Date(),
): Promise<ChatLinkView> {
  if (link.requestId === null)
    return { state: "failed", errorCode: link.errorCode ?? "unexpected" };
  if (!UUID_RE.test(link.requestId)) return { state: "failed", errorCode: "unexpected" };

  const [row] = await db
    .select({
      id: linkResolutionRequest.id,
      status: linkResolutionRequest.status,
      errorCode: linkResolutionRequest.errorCode,
      createdAt: linkResolutionRequest.createdAt,
      source: linkResolutionRequest.source,
      offerId: linkResolutionRequest.offerId,
      imageEmbeddingId: linkResolutionRequest.imageEmbeddingId,
    })
    .from(linkResolutionRequest)
    .where(eq(linkResolutionRequest.id, link.requestId))
    .limit(1);
  if (!row) return { state: "failed", errorCode: "unexpected" };

  if (row.status === "resolved" || row.status === "failed") {
    await reconcileLinkRequestCharge(db, row.id).catch((error: unknown) => {
      console.error(
        "chat link charge reconcile failed",
        error instanceof Error ? error.name : "unknown",
      );
    });
  }

  if (row.status === "failed") {
    return { state: "failed", errorCode: row.errorCode ?? "unexpected" };
  }
  if (row.status === "queued" || row.status === "processing") {
    return now.getTime() - row.createdAt.getTime() > IN_FLIGHT_TTL_MS
      ? { state: "stale" }
      : { state: "pending" };
  }
  const source = parseLinkSource(row.source);
  if (!source) {
    // Eski worker'ın çözdüğü satır: sinyal yok, arama yapılamaz (`getLinkSearchState` ile aynı).
    return { state: "failed", errorCode: "no_product" };
  }
  return {
    state: "resolved",
    linkState: {
      kind: "resolved",
      requestId: row.id,
      offerId: row.offerId,
      imageEmbeddingId: row.imageEmbeddingId,
      source,
    },
    textOnly: source.imageStatus !== "embedded",
  };
}

/**
 * Sayfa okunamadığında yapıştırılan adresin kendisinden aramaya düşülen kodlar
 * (karar 0334). Engelli/geçersiz adres, hak ve hız redleri burada YOK.
 */
const URL_FALLBACK_CODES: ReadonlySet<string> = new Set([
  "robots_disallowed",
  "access_denied",
  "not_found",
  "no_product",
  "unsupported_content",
  "too_large",
  "too_many_redirects",
  "rate_limited",
  "upstream_error",
  "timeout",
  "fetch_failed",
  "http_error",
  "unexpected",
  "queue_unavailable",
]);

export interface ChatLinkSearchResults extends LinkSearchResults {
  /** Aynı seri/modelin farklı renk, kapasite ya da bedeni. */
  variants: LinkResultItem[];
  /** Sayfa okunamadıysa adresten çıkan ürün adı ipucu; okunduysa `null`. */
  fromUrl: { site: string; title: string | null } | null;
}

type ResultLink = Pick<ChatLinkPayload, "requestId" | "errorCode" | "preferences"> &
  Partial<Pick<ChatLinkPayload, "normalizedUrl">>;

function withVariants(
  results: LinkSearchResults,
  sourceTitle: string | null,
  fromUrl: ChatLinkSearchResults["fromUrl"],
): ChatLinkSearchResults {
  const { variants, similar } = splitVariants(sourceTitle, results.similar);
  return { ...results, similar, variants, fromUrl };
}

/** Sayfa okunamadı: ilan kimliği ve adresteki ad ile katalog okunur. Hak harcamaz. */
async function searchFromUrl(
  db: Database,
  link: ResultLink,
  site: string,
  hints: LinkUrlHints,
): Promise<ChatLinkSearchResults | null> {
  const search = (title: string | null, brand: string | null) =>
    findLinkSearchResults(
      db,
      {
        kind: "resolved",
        requestId: link.requestId ?? "",
        offerId: null,
        imageEmbeddingId: null,
        source: {
          site,
          title,
          brand,
          category: null,
          gtin: null,
          mpn: null,
          sku: null,
          imageUrl: null,
          price: null,
          currency: null,
          extractionLayer: null,
          imageStatus: null,
        },
      },
      link.preferences,
      hints.listing,
    );
  let title = hints.title;
  if (isRestrictedText(title)) return null;
  let results = await search(title, null);
  // İlan katalogdaysa benzerler tahmini addan değil, katalog başlığından aranır.
  const known = results.same.find((item) => item.evidence === "url");
  if (known) {
    title = known.title;
    results = await search(known.title, known.brandName);
  }
  return withVariants(results, title, { site, title });
}

/**
 * Mesajın sonuçları, tercihleriyle. Sayfa çözüldüyse sayfa sinyallerinden;
 * okunamadıysa adresten (`fromUrl` dolu). Bekliyorsa ya da adresten hiçbir şey
 * çıkmıyorsa `null`. `view` verilirse ikinci kez sorgulanmaz.
 */
export async function loadChatLinkResults(
  db: Database,
  link: ResultLink,
  view?: ChatLinkView,
): Promise<ChatLinkSearchResults | null> {
  const current = view ?? (await getChatLinkView(db, link));
  if (current.state === "pending") return null;
  const hints = link.normalizedUrl ? linkUrlHints(link.normalizedUrl) : null;
  if (current.state === "resolved") {
    const results = await findLinkSearchResults(
      db,
      current.linkState,
      link.preferences,
      hints?.listing ?? null,
    );
    return withVariants(results, current.linkState.source.title, null);
  }
  const code = current.state === "stale" ? "stale" : current.errorCode;
  if (code !== "stale" && !URL_FALLBACK_CODES.has(code)) return null;
  if (!hints || !(hints.title || hints.listing) || !link.normalizedUrl) return null;
  const site = new URL(link.normalizedUrl).hostname.replace(/^www\./, "");
  return searchFromUrl(db, link, site, hints);
}
