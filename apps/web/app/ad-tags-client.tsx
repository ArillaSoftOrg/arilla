"use client";

import {
  isSafeForPixel,
  isSafeReferrer,
  isStoreExitLink,
  META_SCRIPT_ORIGIN,
} from "@arilla/core/ad-tags";
import { sanitizePage, sanitizeReferrer } from "@arilla/core/ga4-measurement";
import { GTM_SCRIPT_ORIGIN } from "@arilla/core/gtm";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Karar 0337: iki bileşen de YALNIZCA `<ConsentGate category="marketing">` içinde
 * render edilir. Dönüşüm sayılan tek hareket mağaza çıkışıdır (`/git/...`); ürün,
 * arama ya da kullanıcı bilgisi gönderilmez.
 */
function useStoreExit(onExit: () => void) {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.button > 1) return;
      const target = event.target instanceof Element ? event.target : null;
      const href = target?.closest("a[href]")?.getAttribute("href");
      if (href && isStoreExitLink(href, window.location.origin)) onExit();
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
    };
  }, [onExit]);
}

function addScript(id: string, src: string) {
  if (document.getElementById(id)) return;
  const script = document.createElement("script");
  script.id = id;
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

/** Geri çekmede reklam çerezleri hem host'a hem üst alan adına göre silinir. */
function expireCookies(prefixes: readonly string[]) {
  const host = window.location.hostname;
  const apex = host.split(".").slice(-2).join(".");
  for (const pair of document.cookie.split(";")) {
    const name = pair.split("=")[0]?.trim() ?? "";
    if (!prefixes.some((prefix) => name.startsWith(prefix))) continue;
    for (const domain of ["", `; domain=${host}`, `; domain=.${apex}`]) {
      // biome-ignore lint/suspicious/noDocumentCookie: Cookie Store API her tarayıcıda yok.
      document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
    }
  }
}

/** Adres, başlık ve yönlendiren arındırılmış gönderilir; tıklama kimliği korunur. */
function googlePage() {
  const origin = window.location.origin;
  const page = sanitizePage(window.location.href, origin);
  if (page === null) return null;
  const location = new URL(page.location);
  const current = new URLSearchParams(window.location.search);
  for (const key of ["gclid", "gbraid", "wbraid"]) {
    const value = current.get(key);
    if (value) location.searchParams.set(key, value);
  }
  return {
    page_location: location.href,
    page_title: page.title,
    page_referrer: sanitizeReferrer(document.referrer, origin),
  };
}

type DataLayerWindow = { dataLayer?: unknown[] };

function gtag(..._args: unknown[]) {
  const w = window as unknown as DataLayerWindow;
  w.dataLayer = w.dataLayer ?? [];
  // biome-ignore lint/complexity/noArguments: gtag `arguments` nesnesi bekler.
  w.dataLayer.push(arguments);
}

let googleConfigured = false;

function configureGoogleAds(adsId: string): boolean {
  if (googleConfigured) return true;
  const page = googlePage();
  if (page === null) return false;
  googleConfigured = true;
  addScript("google-ads-tag", `${GTM_SCRIPT_ORIGIN}/gtag/js?id=${encodeURIComponent(adsId)}`);
  gtag("js", new Date());
  gtag("config", adsId, page);
  return true;
}

export function GoogleAdsClient({ adsId, label }: { adsId: string; label: string | null }) {
  const pathname = usePathname();

  // biome-ignore lint/correctness/useExhaustiveDependencies: ölçülmeyen yoldan çıkınca yeniden denenir.
  useEffect(() => {
    configureGoogleAds(adsId);
  }, [adsId, pathname]);

  useEffect(() => () => expireCookies(["_gcl_"]), []);

  useStoreExit(() => {
    const page = googlePage();
    if (!label || page === null || !configureGoogleAds(adsId)) return;
    gtag("event", "conversion", { send_to: `${adsId}/${label}`, ...page });
  });

  return null;
}

interface Fbq {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[];
  push?: Fbq;
  loaded?: boolean;
  version?: string;
  disablePushState?: boolean;
}

let metaPixelReady = false;

/** Resmi snippet'in eşdeğeri: kuyruk + betik. Otomatik olay ve rota izleme kapalı. */
function initMetaPixel(pixelId: string): Fbq {
  const w = window as unknown as { fbq?: Fbq; _fbq?: Fbq };
  if (!w.fbq) {
    const fbq: Fbq = (...args: unknown[]) => {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue?.push(args);
    };
    fbq.queue = [];
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    w.fbq = fbq;
    w._fbq = fbq;
  }
  if (!metaPixelReady) {
    metaPixelReady = true;
    w.fbq.disablePushState = true;
    w.fbq("set", "autoConfig", false, pixelId);
    w.fbq("init", pixelId);
    addScript("meta-pixel", `${META_SCRIPT_ORIGIN}/en_US/fbevents.js`);
  }
  return w.fbq;
}

function pixelAllowedHere(): boolean {
  const origin = window.location.origin;
  return isSafeForPixel(window.location.href, origin) && isSafeReferrer(document.referrer, origin);
}

export function MetaPixelClient({ pixelId }: { pixelId: string }) {
  const pathname = usePathname();

  // biome-ignore lint/correctness/useExhaustiveDependencies: rota değişimi tetikleyicidir.
  useEffect(() => {
    if (!pixelAllowedHere()) return;
    const fbq = initMetaPixel(pixelId);
    fbq("consent", "grant");
    fbq("track", "PageView");
  }, [pixelId, pathname]);

  useEffect(
    () => () => {
      (window as unknown as { fbq?: Fbq }).fbq?.("consent", "revoke");
      expireCookies(["_fbp", "_fbc"]);
    },
    [],
  );

  useStoreExit(() => {
    if (pixelAllowedHere()) {
      initMetaPixel(pixelId)("track", "Lead");
      return;
    }
    // Arama/sohbet adresi: betik adresi okuyacağı için yalnızca parametresiz görsel isteği.
    const image = new Image();
    image.referrerPolicy = "origin";
    image.src = `https://www.facebook.com/tr?id=${encodeURIComponent(pixelId)}&ev=Lead&noscript=1`;
  });

  return null;
}
