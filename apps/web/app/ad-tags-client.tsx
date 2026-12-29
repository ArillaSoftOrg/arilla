"use client";

import {
  isSafeForPixel,
  isSafeReferrer,
  isStoreExitLink,
  META_SCRIPT_ORIGIN,
} from "@arilla/core/ad-tags";
import { isOptionalCookieOf } from "@arilla/core/cookie-consent";
import { googlePageFields, sanitizePage, sanitizeReferrer } from "@arilla/core/ga4-measurement";
import { GTM_SCRIPT_ORIGIN } from "@arilla/core/gtm";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { expireCookies } from "./lib/expire-cookies.ts";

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

type DataLayerWindow = { dataLayer?: unknown[] };

function googlePage() {
  return googlePageFields(window.location.href, document.referrer, window.location.origin);
}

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

  useEffect(() => () => expireCookies((name) => name.startsWith("_gcl_")), []);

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

/**
 * Meta betiği yönlendireni `document.referrer`'dan kendisi okur. Site içi yönlendiren arama
 * metni ya da sohbet kimliği taşıyorsa betik görmeden ÖNCE arındırılmış hâliyle değiştirilir.
 */
function maskUnsafeReferrer(origin: string) {
  if (isSafeReferrer(document.referrer, origin)) return;
  const clean = sanitizeReferrer(document.referrer, origin);
  Object.defineProperty(document, "referrer", { configurable: true, get: () => clean });
}

function pixelAllowedHere(): boolean {
  const origin = window.location.origin;
  if (!isSafeForPixel(window.location.href, origin)) return false;
  maskUnsafeReferrer(origin);
  return true;
}

function cookieValue(name: string): string | null {
  const pair = document.cookie.split("; ").find((part) => part.startsWith(`${name}=`));
  return pair ? pair.slice(name.length + 1) : null;
}

/**
 * Arama/sohbet adresinde betik çalıştırılmaz (adresi okur); çıkış görsel isteğiyle bildirilir.
 * Atıf için birinci taraf `_fbp`/`_fbc` ve arındırılmış sayfa adresi eklenir.
 */
function sendImageLead(pixelId: string) {
  const params = new URLSearchParams({ id: pixelId, ev: "Lead", noscript: "1" });
  const page = sanitizePage(window.location.href, window.location.origin);
  if (page) params.set("dl", page.location);
  for (const [key, name] of [
    ["fbp", "_fbp"],
    ["fbc", "_fbc"],
  ] as const) {
    const value = cookieValue(name);
    if (value) params.set(key, value);
  }
  const image = new Image();
  image.referrerPolicy = "origin";
  image.src = `https://www.facebook.com/tr?${params.toString()}`;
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
      expireCookies((name) => isOptionalCookieOf("marketing", name) && name.startsWith("_fb"));
    },
    [],
  );

  useStoreExit(() => {
    if (pixelAllowedHere()) {
      initMetaPixel(pixelId)("track", "Lead");
      return;
    }
    sendImageLead(pixelId);
  });

  return null;
}
