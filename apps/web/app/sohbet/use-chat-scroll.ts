"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import {
  distanceFromBottom,
  INITIAL_SETTLE_MAX_MS,
  INITIAL_SETTLE_QUIET_MS,
  NEAR_BOTTOM_PX,
  replyAnchorDelta,
  shouldAutoScroll,
  shouldFollowInitialLayout,
} from "./chat-scroll.ts";

/** Kullanıcının kaydırmayı devraldığını gösteren olaylar: ilk açılış alta tutması hemen bırakılır. */
const USER_INPUT_EVENTS = ["wheel", "touchstart", "touchmove", "keydown", "pointerdown"] as const;

function fromBottom(): number {
  return distanceFromBottom(
    document.documentElement.scrollHeight,
    window.scrollY,
    window.innerHeight,
  );
}

/** Son asistan yanıtının başı ekranda mı (altta sabit kutunun üstünde)? Görünüyorsa kullanıcı onu okuyor. */
function latestReplyInView(): boolean {
  const all = document.querySelectorAll("[data-message]");
  const last = all[all.length - 1];
  if (!last) return true;
  const rect = last.getBoundingClientRect();
  return rect.top < window.innerHeight - 160 && rect.bottom > 0;
}

/**
 * Yanıt geldiğinde sayfanın sonuna ATLAMAZ (karar 0201 düzeltmesi): kullanıcı mesajı ve yanıtın başı
 * görünür kalır. Yalnız ekran dışına çıkmışlarsa kullanıcı mesajı başlığın altına hizalanır.
 */
function alignToReply(dockHeight: number): void {
  const all = document.querySelectorAll("[data-message]");
  const reply = all[all.length - 1];
  const userRow = reply?.previousElementSibling;
  if (!reply || !userRow) return;
  const delta = replyAnchorDelta({
    userTop: userRow.getBoundingClientRect().top,
    replyTop: reply.getBoundingClientRect().top,
    viewportHeight: window.innerHeight,
    dockHeight,
  });
  if (delta === null) return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  window.scrollBy({ top: delta, behavior: reduce ? "auto" : "smooth" });
}

/**
 * Akıllı kaydırma (karar 0201, 0300): gönderince ve ilk açılışta alta; kendi mesajı sunucudan
 * gelince (eski ızgaralar küçülür) yerini korur; yanıt gelince zorla kaydırmaz. Kullanıcı elle
 * kaydırdıysa gönderim sonrası yeniden hizalama da yapılmaz.
 */
export function useChatScroll({
  bottomRef,
  lastSeq,
  working,
  awaitingReply = false,
  signal,
}: {
  bottomRef: RefObject<HTMLDivElement | null>;
  lastSeq: number;
  working: boolean;
  /** Son mesaj kullanıcınındır (ilk mesaj/yenileme): yanıt `lastSeq + 1`, aksi halde kendi mesajı + yanıt. */
  awaitingReply?: boolean;
  /** İçeriği değiştiren diğer durumlar (hata, önizleme). */
  signal: unknown;
}) {
  const [newReply, setNewReply] = useState(false);
  const [away, setAway] = useState(false);
  const scrolledOnceRef = useRef(false);
  const prevWorkingRef = useRef(false);
  // Gönderim sonrası beklenen sıralar: kullanıcının kendi mesajı (yalnız gönderimde) ve yanıt.
  const sentAtSeqRef = useRef<number | null>(null);
  const userSeqRef = useRef<number | null>(null);
  const replySeqRef = useRef<number | null>(null);
  const nearBottomRef = useRef(true);
  // Programatik yumuşak kaydırmanın süresi (ms damgası): kullanıcı dokununca iptal edilir.
  const smoothUntilRef = useRef(0);

  const scrollToBottom = useCallback(
    (smooth = true) => {
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
      if (smooth && !reduce) smoothUntilRef.current = Date.now() + 900;
      bottomRef.current?.scrollIntoView({
        block: "end",
        behavior: smooth && !reduce ? "smooth" : "auto",
      });
      setNewReply(false);
    },
    [bottomRef],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: kaydırma tetikleyicileri bilinçli.
  useEffect(() => {
    const initial = !scrolledOnceRef.current;
    scrolledOnceRef.current = true;
    const userJustSent = working && !prevWorkingRef.current;
    prevWorkingRef.current = working;
    if (shouldAutoScroll({ userJustSent, initial })) {
      // İlk açılış: sonuç ızgarası bu anda henüz yerleşmemiştir; alta tutma aşağıdaki
      // `settle` etkisindedir (tek seferlik kaydırma düzen büyüyünce yerinde kalıyordu).
      if (initial && !userJustSent) return;
      if (userJustSent) {
        sentAtSeqRef.current = lastSeq;
        userSeqRef.current = awaitingReply ? null : lastSeq + 1;
        replySeqRef.current = lastSeq + (awaitingReply ? 1 : 2);
      }
      scrollToBottom();
      return;
    }
    // Kendi mesajı sunucudan geldi (eski ızgaralar küçülür): kullanıcının mesajı yerinde kalsın.
    if (userSeqRef.current !== null && lastSeq === userSeqRef.current) {
      userSeqRef.current = null;
      scrollToBottom(false);
      return;
    }
    // Yanıt geldi: sayfanın sonuna ATLAMA. Kullanıcı mesajı ve yanıtın başı görünür kalsın;
    // kullanıcı bu arada elle kaydırdıysa (`onUser` iptal eder) dokunulmaz.
    if (replySeqRef.current !== null && lastSeq >= replySeqRef.current) {
      replySeqRef.current = null;
      sentAtSeqRef.current = null;
      // İptal edilmez: aynı karede `working` de değişir; hizalama yine de bir kez çalışmalı.
      requestAnimationFrame(() => {
        const dock = document.querySelector<HTMLElement>("[data-chat-dock]");
        alignToReply(dock?.offsetHeight ?? 0);
      });
      return;
    }
    if (working) return;
    const frame = requestAnimationFrame(() => {
      if (fromBottom() > NEAR_BOTTOM_PX && !latestReplyInView()) setNewReply(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [lastSeq, working, signal]);

  // İlk açılış (karar 0201 §2): sayfa alta kaydırılır, ama sonuç ızgarası ve görseller yerleştikçe
  // belge büyür. Düzen sakinleşene (yeni büyüme yok) ya da üst sınıra kadar alt uç izlenir; kullanıcı
  // dokunur/tekerlek/tuşa basar/kaydırma çubuğunu tutarsa HEMEN bırakılır. Sonradan (sakinleşmeden
  // sonra) yüklenen görseller ve akan içerik kaydırmayı tetiklemez.
  useEffect(() => {
    const nav = performance.getEntriesByType?.("navigation")?.[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (!shouldFollowInitialLayout({ navigationType: nav?.type, scrollY: window.scrollY })) return;
    let active = true;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    let lastHeight = -1;
    function stop() {
      if (!active) return;
      active = false;
      clearTimeout(quiet);
      clearTimeout(cap);
      resize?.disconnect();
      for (const type of USER_INPUT_EVENTS) window.removeEventListener(type, stop, true);
    }
    // `scrollIntoView` kullanılmaz: alt sentinelin `scroll-margin-bottom` değeri sabit alt panelin (soru
    // paneli) yüksekliğidir ve panel yerleşince belge yüksekliği değişmeden güncellenir; erken bir
    // çağrı mobilde panel yüksekliği kadar (≈270 px) kısa kalırdı. Belgenin sonu her zaman doğrudur.
    function toBottom() {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "auto" });
    }
    function onResize() {
      if (!active) return;
      const height = document.documentElement.scrollHeight;
      if (height === lastHeight) return;
      lastHeight = height;
      toBottom();
      clearTimeout(quiet);
      quiet = setTimeout(stop, INITIAL_SETTLE_QUIET_MS);
    }
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onResize);
    const cap = setTimeout(stop, INITIAL_SETTLE_MAX_MS);
    for (const type of USER_INPUT_EVENTS)
      window.addEventListener(type, stop, { capture: true, passive: true });
    resize?.observe(document.body);
    onResize();
    return stop;
  }, []);

  // WebKit `overflow-anchor` desteklemez: sonradan gelen blok (değerlendirme, öne çıkanlar, görsel)
  // görünümün ÜSTÜNDEKİ içeriği büyütünce okunan yer kayar. Yalnız bu durumda, görünümdeki ilk
  // öğenin konumunu koruyan küçük bir yedek çalışır; destekleyen tarayıcılarda hiçbir şey yapmaz.
  useEffect(() => {
    if (typeof CSS !== "undefined" && CSS.supports?.("overflow-anchor", "auto")) return;
    let anchor: Element | null = null;
    let anchorTop = 0;
    function pick() {
      const items = document.querySelectorAll("[data-message] > *, [data-message]");
      anchor = null;
      for (const item of items) {
        const rect = item.getBoundingClientRect();
        if (rect.bottom > 8 && rect.top < window.innerHeight) {
          anchor = item;
          anchorTop = rect.top;
          break;
        }
      }
    }
    function compensate() {
      if (!anchor || !anchor.isConnected || nearBottomRef.current) return pick();
      const delta = anchor.getBoundingClientRect().top - anchorTop;
      if (Math.abs(delta) > 1 && window.scrollY > 0)
        window.scrollBy({ top: delta, behavior: "auto" });
      pick();
    }
    pick();
    window.addEventListener("scroll", pick, { passive: true });
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(compensate);
    resize?.observe(document.body);
    return () => {
      window.removeEventListener("scroll", pick);
      resize?.disconnect();
    };
  }, []);

  useEffect(() => {
    function onScroll() {
      const distance = fromBottom();
      nearBottomRef.current = distance <= NEAR_BOTTOM_PX;
      if (nearBottomRef.current || latestReplyInView()) setNewReply(false);
      setAway(distance > window.innerHeight);
    }
    // Elle kaydırma: kullanıcı okuyor, gönderim sonrası hizalama iptal.
    function onUser() {
      sentAtSeqRef.current = null;
      userSeqRef.current = null;
      replySeqRef.current = null;
      // Süren yumuşak kaydırma kullanıcının parmağıyla/tekeriyle yarışmasın: bulunduğu yerde durur.
      if (smoothUntilRef.current > Date.now()) {
        smoothUntilRef.current = 0;
        window.scrollTo({ top: window.scrollY, behavior: "auto" });
      }
    }
    // Kaydırma olayı olmadan da içerik kısalabilir (panel kapanır, ızgara küçülür).
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onScroll);
    resize?.observe(document.body);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", onUser, { passive: true });
    window.addEventListener("touchmove", onUser, { passive: true });
    return () => {
      resize?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", onUser);
      window.removeEventListener("touchmove", onUser);
    };
  }, []);

  return { newReply, away, nearBottomRef, scrollToBottom };
}
