import {
  applyIntentV2,
  buildSearchSummary,
  canAccessProduct,
  createPostgresSearchProvider,
  createSeedAliasSource,
  formatTraceForLog,
  isRedisUnavailableError,
  isUnanswered,
  normalizeParsedForSearch,
  prepareSearchFilters,
  type QueryObject,
  recordActivity,
  recordLibraryCandidates,
  recordProductDemand,
  recordSearchAndCheckWall,
  recordTextSearchQuality,
  resolveQuery,
  type SearchSummaryIntent,
  type SortMode,
  searchWithFallback,
  selectLibraryCandidates,
  serveSemantic,
  TEXT_SEARCH_TIMEOUT_MS,
  withExplicitUiCategory,
} from "@arilla/core";
import { ANONYMOUS_SESSION_COOKIE, validAnonymousSessionId } from "@arilla/core/anonymous-session";
import { getDatabase } from "@arilla/db";
import { ClarificationBar, SortTabs } from "@arilla/ui";
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { clientIp } from "../client-ip.ts";
import { readConsent } from "../consent.ts";
import { verifySession } from "../dal.ts";
import styles from "./search.module.css";
import { SearchFallbackResults, SearchNoResults } from "./search-fallback-results.tsx";
import { ResultGrid, resultCountLabel } from "./search-results.tsx";
import { SearchWallGateClient } from "./search-wall-gate-client.tsx";
import { WebGridItems, WebOnlyResults } from "./web-search-section.tsx";
import type { WebSearchBundle } from "./web-search-start.ts";

export const PAGE_SIZE = 24;

/**
 * Metin aramasinin sonuca bagli bolgesi: arama duvari, sonuc sayisi, kategori
 * netlestirme cubugu, siralama sekmeleri, izgara ve sayfalama.
 *
 * Sayfa bunu kendi `<Suspense>` sinirinin icinde cizer: arama kutusu,
 * netlestirme sorusu ve anlasilan cipler sonuc beklenirken yerinde kalir;
 * yalnizca bu bolge iskelete doner (docs/pages.md "Yükleniyor").
 */
export async function TextSearchResults({
  query,
  queryObject,
  isNewSearch,
  requestedSort,
  page,
  cursor,
  hrefFor,
  clarificationAsked = false,
  summaryIntent = null,
  webSearch = null,
  uiCategory = null,
}: {
  query: string;
  /** Konusma yolundan derlenmis sorgu; yoksa mevcut `resolveQuery` yolu. */
  queryObject: QueryObject | null;
  /** Arama duvari yalnizca yeni bir aramada sayilir, konusma adiminda degil. */
  isNewSearch: boolean;
  requestedSort: SortMode;
  page: number;
  /** Karar 0370: onceki sayfanin biraktigi ham aday konumu (`imlec`). */
  cursor?: number | undefined;
  hrefFor: (target: { sort: SortMode; page?: number; cursor?: number }) => string;
  /** Konuşma planı bu aramada netleştirme sorusu sordu (arama kalitesi sayacı). */
  clarificationAsked?: boolean;
  /**
   * Karar 0063: model yorumu uygulandıysa kısa yapay zekâ özeti. Yalnızca
   * doğrulanmış yorum + gerçek sonuç sayısından kurulur; yoksa gösterilmez.
   */
  summaryIntent?: SearchSummaryIntent | null;
  /**
   * Karar 0102: veritabanı aramasıyla paralel başlatılmış internet araması
   * (bayrak kapalıysa `null`). Veritabanı sonuçları bunu BEKLEMEZ.
   */
  webSearch?: Promise<WebSearchBundle> | null;
  /** Karar 0190: arayuzden secilen, katalogda dogrulanmis kategori (`explicit_ui`). */
  uiCategory?: string | null;
}) {
  const db = getDatabase();

  // decision 0002: ilk N sorgu serbest, sonrasında modal. Girişi olanlar için
  // hiç sayılmaz; session_id proxy.ts tarafından garanti edilir ama bu istek
  // proxy'nin ilk kez yazdığı çerezi henüz görmüyor olabilir (Next: Server
  // Component render sırasında çerez okunur, o istekte YAZILAMAZ).
  let shouldShowWall = false;
  const user = await verifySession();
  if (!user && isNewSearch) {
    const sessionId = validAnonymousSessionId(
      (await cookies()).get(ANONYMOUS_SESSION_COOKIE)?.value,
    );
    if (sessionId) {
      // Arama duvari yalnizca surtunme (karar 0002): Redis erisilemezse arama
      // calismaya devam eder, duvar bu istekte atlanir ve durum loglanir.
      try {
        shouldShowWall = (await recordSearchAndCheckWall(sessionId)).shouldShowWall;
      } catch (error) {
        if (!isRedisUnavailableError(error)) throw error;
        console.error("[ara] search wall skipped: redis unavailable");
      }
    }
  }

  let parsed: QueryObject;
  let parserTier: number | null = null;
  let needsClarification = false;
  let candidateCategories: Awaited<ReturnType<typeof resolveQuery>>["candidateCategories"] = null;
  if (queryObject) {
    parsed = queryObject;
  } else {
    ({ parsed, parserTier, needsClarification, candidateCategories } = await resolveQuery(
      db,
      query,
    ));
  }

  const hasAnchor = parsed.anchor !== null;
  // C1'in metin ayristiricisi her zaman anchor: null uretir (kapsami disinda);
  // C2'nin search()'u closest_match'i anchor'siz kabul etmez. Metin
  // aramasinda bu sekme bu yuzden her zaman devre disi.
  const effectiveSort: SortMode =
    requestedSort === "closest_match" && !hasAnchor ? "balanced" : requestedSort;

  // Yapay zekasiz asamali arama (docs/decisions/0066): once mevcut yol; sonuc yoksa
  // ya da yalnizca model kodu celiskili urunler varsa kontrollu gevsetme. Istek
  // yolunda model cagrisi yok.
  // Yazim duzeltme (karar 0172): bayrak kapaliyken `parsed` aynen doner; acikken duzeltmeler
  // yalnizca bu aramanin kopyasina alternatif olarak eklenir (onbellege yazilmaz).
  // IntentV2 (karar 0171): `QUERY_INTENT_V2=on` ve `GEMINI_REALTIME_ENABLED=true` iken
  // yalnizca dogrulanmis kesin filtreler bos alanlara eklenir; kapali/hata -> `parsed` aynen.
  const intent = await applyIntentV2(db, query, parsed, {
    actor: { userId: user?.id ?? null, ip: clientIp(await headers()) },
  });
  const normalized = await normalizeParsedForSearch(db, intent.parsed);
  // Karar 0190: arayuz kategorisi metin/IntentV2 kategorisini ezer ve gevsetilmez; metin
  // kaynakli kesin kategori katalogda yoksa yalniz siralama ipucuna duser.
  const searchParsed = await prepareSearchFilters(
    db,
    uiCategory
      ? { ...normalized, filters: withExplicitUiCategory(normalized.filters, uiCategory) }
      : normalized,
  );
  const lexicalOutcome = await searchWithFallback(
    createPostgresSearchProvider(db, { statementTimeoutMs: TEXT_SEARCH_TIMEOUT_MS }),
    {
      parsed: { ...searchParsed, sort: effectiveSort },
      sort: effectiveSort,
      page,
      pageSize: PAGE_SIZE,
      ...(cursor === undefined ? {} : { cursor }),
    },
    {
      aliases: createSeedAliasSource(),
      onTrace: (trace) => {
        // Sorgu metni loga girmez (kisisel veri); yalnizca sayi ve sabit kodlar.
        if (trace.mode !== "results" || trace.stage !== "exact") {
          console.info(formatTraceForLog(trace));
        }
      },
    },
  );
  // Anlamsal sunum (karar 0190): `SEMANTIC_SEARCH_MODE=on` degilse I/O yok, sonuc aynen; her
  // hatada metin sonucu aynen.
  const { outcome } = await serveSemantic(db, searchParsed, lexicalOutcome, {
    page,
    sort: effectiveSort,
  });
  const isFallback = outcome.mode === "fallback";
  const items = outcome.items;
  // Yakin sonuclar "sonuc" sayilmaz: sayac ve analitik gercek eslesmeyi olcer.
  const resultTotal = outcome.mode === "results" ? outcome.total : 0;

  // 0049 §7: rızalı davranışsal analitik. Yalnızca girişli kullanıcıda, yeni
  // bir aramanın ilk sayfasında. Rıza kapısı ve tekrar bastırma core'da.
  // Analitik hatası aramayı asla bozmaz.
  if (user && isNewSearch && page === 1) {
    try {
      await recordActivity(db, {
        userId: user.id,
        cookieConsent: await readConsent(),
        event: { kind: "search_submitted", query, resultCount: resultTotal },
      });
    } catch (error) {
      console.error("[ara] activity failed", error instanceof Error ? error.name : "unknown");
    }
  }

  // Karar 0217: Kütüphane. İlk 3 gerçek ürün aday; rıza/tekrar/sınır core'da. Yanıttan sonra
  // çalışır, aramayı yavaşlatmaz ve hatası aramayı bozmaz. Sorgu metni saklanmaz.
  if (user && canAccessProduct(user)) {
    const candidates = selectLibraryCandidates({
      mode: outcome.mode,
      items,
      sort: effectiveSort,
      isNewSearch,
      page,
    });
    if (candidates.length > 0) {
      const userId = user.id;
      after(async () => {
        try {
          await recordLibraryCandidates(db, { userId, candidates });
        } catch (error) {
          console.error(
            "[kutuphane] record failed",
            error instanceof Error ? error.name : "unknown",
          );
        }
      });
    }
  }

  // Karar 0054: kimliksiz günlük arama kalitesi özeti (`search_query_day`).
  // Analitik olayı değil, rızaya bağlı değil; kişisel veri içeren sorgu core'da
  // hiç yazılmaz. Yalnızca yeni aramanın varsayılan sekmedeki ilk sayfası
  // sayılır (sayfa/sekme gezinmesi aynı aramayı ikinci kez saymaz). `after`:
  // yanıt gönderildikten sonra çalışır, aramayı yavaşlatmaz; core asla fırlatmaz.
  if (isNewSearch && page === 1 && requestedSort === "balanced") {
    const quality = {
      query,
      resultCount: resultTotal,
      usedFallback: isFallback,
      clarification: clarificationAsked || needsClarification,
      // Konuşma yolu da sözlükten derlenir: kademe 2.
      parserTier: parserTier ?? 2,
    };
    try {
      after(() => recordTextSearchQuality(db, quality));
    } catch {
      console.error("[ara] search quality skipped");
    }
  }

  // Karar 0389: bulunamayan arama, kullanıcıya söz vermeden toplayıcıya not edilir (bayrak kapalıyken I/O yok).
  if (isUnanswered(outcome) && isNewSearch && page === 1) {
    try {
      after(() => recordProductDemand(db, query));
    } catch {
      console.error("[ara] product demand skipped");
    }
  }

  const tabs = [
    {
      value: "balanced",
      label: "Bizim seçtiklerimiz",
      href: hrefFor({ sort: "balanced" }),
      active: effectiveSort === "balanced",
    },
    {
      value: "best_deal",
      label: "En iyi fırsatlar",
      href: hrefFor({ sort: "best_deal" }),
      active: effectiveSort === "best_deal",
    },
    {
      value: "closest_match",
      label: "En yakın eşleşmeler",
      href: hrefFor({ sort: "closest_match" }),
      active: effectiveSort === "closest_match",
      disabled: !hasAnchor,
      disabledHint: "Bu arama için kullanılamıyor",
    },
  ];

  // Karar 0370: dogrulama acikken toplam alt sinir olabilir; "sonraki"yi imlec belirler.
  const hasNext =
    outcome.nextCursor === undefined ? page * PAGE_SIZE < resultTotal : outcome.nextCursor !== null;
  const totalPages = Math.max(Math.ceil(resultTotal / PAGE_SIZE), page + (hasNext ? 1 : 0));
  // Ikinci model cagrisi yok: ozet ayni yorumdan ve gercek sonuc sayisindan
  // (karar 0063). Asamali arama (0066) hic sonuc gostermiyorsa (`empty`) ozet
  // de gosterilmez: "en yakin sonuclar" demek yanlis olurdu.
  const aiSummary =
    summaryIntent && page === 1 && outcome.mode !== "empty"
      ? buildSearchSummary(summaryIntent, {
          resultCount: resultTotal,
          usedFallback: isFallback,
        })
      : null;

  const webItems =
    webSearch && page === 1 ? (
      <WebGridItems
        promise={webSearch}
        catalog={items.map((item) => ({
          title: item.title,
          imageUrl: item.primaryImageUrl,
        }))}
      />
    ) : null;

  return (
    <>
      <SearchWallGateClient show={shouldShowWall} />

      {aiSummary ? (
        <section className={styles.aiSummary} aria-label="Yapay zekâ arama özeti">
          <span className={styles.aiSummaryLabel}>Yapay zekâ yorumu</span>
          <p className={styles.aiSummaryText}>{aiSummary}</p>
        </section>
      ) : null}

      {outcome.mode === "results" ? (
        <p id="sonuc-sayisi" className={styles.count} role="status">
          {resultCountLabel(resultTotal, outcome.totalCapped === true)}
        </p>
      ) : null}

      <div className={styles.controls}>
        {needsClarification && candidateCategories && candidateCategories.length > 0 ? (
          <ClarificationBar
            intro="Hangisini arıyorsun?"
            candidates={candidateCategories.map((id) => ({
              label: `Kategori ${id}`,
              href: `/?q=${encodeURIComponent(query)}&kategori=${id}`,
            }))}
            otherLabel="Başka bir şey"
            otherPlaceholder="Ne arıyorsun?"
            searchAction="/sohbet"
            queryParamName="q"
          />
        ) : null}

        {/* Sekmeler yalnizca gercek sonuclari siralar; yakin sonuclar alakaya gore dizilir. */}
        {outcome.mode === "results" ? <SortTabs tabs={tabs} /> : null}
      </div>

      {/* Karar 0106: internet kartları katalog kartlarıyla AYNI ızgarada, sonuna eklenir;
          katalog internet aramasını beklemez, mevcut kartlar yer değiştirmez. */}
      {outcome.mode === "fallback" ? (
        <SearchFallbackResults items={items} extra={webItems} />
      ) : outcome.mode === "empty" ? (
        webSearch && page === 1 ? (
          <WebOnlyResults
            promise={webSearch}
            catalog={[]}
            empty={<SearchNoResults incomplete={outcome.trace.truncated} />}
          />
        ) : (
          <SearchNoResults incomplete={outcome.trace.truncated} />
        )
      ) : (
        <ResultGrid items={items} extra={webItems} />
      )}

      {outcome.mode === "results" && (page > 1 || hasNext) ? (
        <nav className={styles.pagination} aria-label="Sayfalama">
          {page > 1 ? (
            <a
              href={hrefFor({ sort: effectiveSort, page: page - 1 })}
              rel="prev"
              className={styles.pageLink}
              aria-label="Önceki sayfa"
            >
              Önceki
            </a>
          ) : null}
          <p className={styles.pageStatus}>
            Sayfa {page} / {totalPages}
            {outcome.totalCapped === true ? "+" : ""}
          </p>
          {hasNext ? (
            <a
              href={hrefFor({
                sort: effectiveSort,
                page: page + 1,
                ...(outcome.nextCursor == null ? {} : { cursor: outcome.nextCursor }),
              })}
              rel="next"
              className={styles.pageLink}
              aria-label="Sonraki sayfa"
            >
              Sonraki
            </a>
          ) : null}
        </nav>
      ) : null}
    </>
  );
}
