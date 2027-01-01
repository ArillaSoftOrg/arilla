"use client";

import { isSafeForReplay } from "@arilla/core/ad-tags";
import { isOptionalCookieOf } from "@arilla/core/cookie-consent";
import { ga4DisableKey, googlePageFields, pageViewKey } from "@arilla/core/ga4-measurement";
import { CLARITY_SCRIPT_ORIGIN, consentModeState, GTM_SCRIPT_ORIGIN } from "@arilla/core/gtm";
import { useEffect } from "react";
import { expireCookies } from "./lib/expire-cookies.ts";
import { maskReferrer } from "./lib/mask-referrer.ts";

type DataLayerWindow = { dataLayer?: unknown[] } & Record<string, unknown>;

function dataLayer(): unknown[] {
  const w = window as unknown as DataLayerWindow;
  w.dataLayer = w.dataLayer ?? [];
  return w.dataLayer;
}

/** Resmi gtag deseni: dataLayer'a dizi değil `arguments` nesnesi girer. */
function gtagCommand(..._args: unknown[]): unknown {
  // biome-ignore lint/complexity/noArguments: gtag/GTM `arguments` nesnesi bekler.
  return arguments;
}

let analyticsAllowed = false;

/** İzin yoksa ya da sayfa ölçülmüyorsa GA4 resmi bayrakla susturulur (hiç istek gitmez). */
function setGa4Disabled(ga4Id: string | null, disabled: boolean) {
  if (!ga4Id) return;
  (window as unknown as DataLayerWindow)[ga4DisableKey(ga4Id)] = disabled;
}

/**
 * Consent Mode v2 senkronu (karar 0219, 0337). İlk tercih `<head>` betiğiyle uygulanır; bu bileşen
 * rıza değişince `consent update` gönderir. Analitik izni yoksa GA4 kapatılır ve `_ga` çerezleri
 * silinir. Reklam sinyalleri pazarlama rızasına bağlıdır; iki izin birbirinden bağımsızdır.
 */
export function GtmConsentSync({
  analyticsGranted,
  marketingGranted,
  ga4Id,
}: {
  analyticsGranted: boolean;
  marketingGranted: boolean;
  ga4Id: string | null;
}) {
  useEffect(() => {
    analyticsAllowed = analyticsGranted;
    setGa4Disabled(ga4Id, !analyticsGranted);
    dataLayer().push(
      gtagCommand("consent", "update", consentModeState(analyticsGranted, marketingGranted)),
    );
    if (!analyticsGranted) expireCookies((name) => isOptionalCookieOf("analytics", name));
  }, [analyticsGranted, marketingGranted, ga4Id]);
  return null;
}

let lastLocation: string | null = null;
/** Son sayılan sayfa; yalnız bellekte (sohbet kimliği içerebilir). */
let lastPageKey: string | null = null;
let gtmStarted = false;
let historyWatched = false;

/** Geçerli sayfanın arındırılmış alanları; GA4 adres çubuğunu kendisi okumasın diye `set` edilir. */
function measuredPage(ga4Id: string | null) {
  const page = googlePageFields(
    window.location.href,
    lastLocation ?? document.referrer,
    window.location.origin,
  );
  const unmeasured = page === null || window.location.pathname.startsWith("/yonetim");
  setGa4Disabled(ga4Id, !analyticsAllowed || unmeasured);
  if (unmeasured || page === null) return null;
  // Aynı sayfa içi `replaceState` yönlendireni bozmasın.
  if (page.page_location === lastLocation) return { page_location: page.page_location };
  lastLocation = page.page_location;
  return page;
}

function startGtm(gtmId: string, ga4Id: string | null) {
  const page = measuredPage(ga4Id);
  if (page === null) return;
  if (gtmStarted) {
    dataLayer().push(gtagCommand("set", page));
    return;
  }
  gtmStarted = true;
  // İlk sayfanın `page_view`ı Google etiketindendir; burada yalnız kimliği tutulur.
  lastPageKey = pageViewKey(window.location.href, window.location.origin);
  // Kuyrukta bekleyen olaylardan da ÖNCE uygulanmalı.
  dataLayer().unshift(gtagCommand("set", page));
  dataLayer().push({ "gtm.start": Date.now(), event: "gtm.js" });
  const script = document.createElement("script");
  script.async = true;
  script.src = `${GTM_SCRIPT_ORIGIN}/gtm.js?id=${encodeURIComponent(gtmId)}`;
  document.head.appendChild(script);
}

/**
 * Uygulama içi geçiş: sayfa gerçekten değiştiyse `spa_page_view` (GTM'de `page_view` olayı).
 * GA4'ün otomatik geçmiş ölçümü kapalıdır; tek kaynak budur.
 */
function onRouteChange(gtmId: string, ga4Id: string | null) {
  const wasStarted = gtmStarted;
  const referrer = lastLocation ?? "";
  startGtm(gtmId, ga4Id);
  if (!wasStarted) return;
  const key = pageViewKey(window.location.href, window.location.origin);
  if (key === lastPageKey) return;
  lastPageKey = key;
  if (key === null || !analyticsAllowed) return;
  const page = googlePageFields(window.location.href, referrer, window.location.origin);
  if (page === null) return;
  dataLayer().push({
    event: "spa_page_view",
    page_location_safe: page.page_location,
    page_referrer_safe: page.page_referrer,
    page_title_safe: page.page_title,
  });
}

/**
 * Rota değişiminde arındırılmış alanlar GTM'in kendi geçmiş dinleyicisinden ÖNCE yazılır: bu
 * sarmalayıcı GTM yüklenmeden kurulduğu için GTM onu çağırdıktan sonra olayını üretir.
 */
function watchHistory(gtmId: string, ga4Id: string | null) {
  if (historyWatched) return;
  historyWatched = true;
  const update = () => onRouteChange(gtmId, ga4Id);
  for (const method of ["pushState", "replaceState"] as const) {
    const original = window.history[method].bind(window.history);
    window.history[method] = (...args: Parameters<History["pushState"]>) => {
      original(...args);
      update();
    };
  }
  window.addEventListener("popstate", update);
}

/**
 * GTM (ve içindeki GA4) YALNIZCA analitik rızasıyla yüklenir: `<ConsentGate category="analytics">`
 * içinde render edilir. Yönetim alanında ve ölçülmeyen yollarda yüklenmez. Rıza geri alınırsa
 * yüklenmiş kapsayıcı kalır ama GA4 `ga-disable` ile susar (`GtmConsentSync`).
 */
export function GtmLoader({ gtmId, ga4Id }: { gtmId: string; ga4Id: string | null }) {
  useEffect(() => {
    analyticsAllowed = true;
    watchHistory(gtmId, ga4Id);
    startGtm(gtmId, ga4Id);
  }, [gtmId, ga4Id]);
  return null;
}

type ClarityFn = (...args: unknown[]) => void;

let replayAllowed = false;
let replayRunning = false;
let replayHistoryWatched = false;
/** Kaydın en son çalışabildiği adres. */
let replaySafeHref: string | null = null;

function clarity(...args: unknown[]) {
  (window as unknown as { clarity?: ClarityFn }).clarity?.(...args);
}

function stopReplay() {
  if (!replayRunning) return;
  replayRunning = false;
  clarity("stop");
}

/** İzin ve sayfaya göre kaydı başlatır, sürdürür ya da durdurur. */
function syncReplay(projectId: string) {
  const origin = window.location.origin;
  if (!replayAllowed || !isSafeForReplay(window.location.href, origin)) {
    stopReplay();
    return;
  }
  replaySafeHref = window.location.href;
  if (replayRunning) return;
  replayRunning = true;
  const w = window as unknown as { clarity?: ClarityFn };
  if (!w.clarity) {
    maskReferrer(origin, (referrer) => isSafeForReplay(referrer, origin));
    // Resmi snippet'in eşdeğeri (CSP `unsafe-eval` vermez): kuyruk + betik etiketi.
    const queue: ClarityFn & { q?: unknown[] } = function clarityQueue(...args: unknown[]) {
      queue.q = queue.q ?? [];
      queue.q.push(args);
    };
    w.clarity = queue;
    const script = document.createElement("script");
    script.async = true;
    script.src = `${CLARITY_SCRIPT_ORIGIN}/tag/${encodeURIComponent(projectId)}`;
    document.head.appendChild(script);
  } else {
    clarity("start");
  }
  clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" });
}

/**
 * Geri/ileri tuşunda adres çoktan değişmiştir ve Clarity durdurulurken son paketi O ANKİ adresle
 * yollar. Bu yüzden durdurma boyunca adres önceki güvenli adrese çevrilip hemen geri yazılır.
 * Yerel `replaceState` kullanılır: yönlendirici ve diğer sarmalayıcılar görmez.
 */
function onReplayPopState(projectId: string) {
  const { href, origin } = window.location;
  if (replayRunning && replaySafeHref && !isSafeForReplay(href, origin)) {
    const state = window.history.state;
    const replace = (url: string) =>
      History.prototype.replaceState.call(window.history, state, "", url);
    replace(replaySafeHref);
    stopReplay();
    replace(href);
  }
  syncReplay(projectId);
}

/**
 * Kayıt, adres arama/sohbet sayfasına dönmeden ÖNCE durdurulur. Sarmalayıcı Clarity yüklenmeden
 * kurulduğu için Clarity'nin kendi geçmiş dinleyicisinin içinde kalır.
 */
function watchReplayHistory(projectId: string) {
  if (replayHistoryWatched) return;
  replayHistoryWatched = true;
  for (const method of ["pushState", "replaceState"] as const) {
    const original = window.history[method].bind(window.history);
    window.history[method] = (...args: Parameters<History["pushState"]>) => {
      const target = new URL(args[2] ?? window.location.href, window.location.href);
      if (!isSafeForReplay(target.href, window.location.origin)) stopReplay();
      original(...args);
      syncReplay(projectId);
    };
  }
  // Clarity `popstate`'i capture aşamasında dinler; ondan ÖNCE çalışmak için aynı aşama gerekir.
  window.addEventListener("popstate", () => onReplayPopState(projectId), true);
}

/**
 * Microsoft Clarity (karar 0219, 0339). YALNIZCA `<ConsentGate category="analytics">` içinde
 * render edilir: onaydan önce betik hiç yüklenmez. Arama ve sohbet sayfalarında kayıt yapılmaz.
 * Rıza geri alınınca `consentv2` denied (çerezler kapanır) ve kayıt durdurulur. Maskeleme (Katı)
 * panelde; kodda ayrıca `data-clarity-mask="True"` ile alan bazlı maskelenir.
 */
export function ClarityClient({ projectId }: { projectId: string }) {
  useEffect(() => {
    replayAllowed = true;
    watchReplayHistory(projectId);
    syncReplay(projectId);
    return () => {
      replayAllowed = false;
      clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "denied" });
      // Onay sinyali tek başına kaydı durdurmaz (çerezsiz sürer): betik de durdurulur.
      stopReplay();
    };
  }, [projectId]);
  return null;
}
