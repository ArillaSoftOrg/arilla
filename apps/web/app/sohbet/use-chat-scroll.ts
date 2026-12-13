"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { distanceFromBottom, NEAR_BOTTOM_PX, shouldAutoScroll } from "./chat-scroll.ts";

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
 * Akıllı kaydırma (karar 0201, 0300): gönderince ve ilk açılışta alta; kendi mesajı sunucudan
 * gelince (eski ızgaralar küçülür) yerini korur; yanıt gelince zorla kaydırmaz. Kullanıcı elle
 * kaydırdıysa gönderim sonrası yeniden hizalama da yapılmaz.
 */
export function useChatScroll({
  bottomRef,
  lastSeq,
  working,
  signal,
}: {
  bottomRef: RefObject<HTMLDivElement | null>;
  lastSeq: number;
  working: boolean;
  /** İçeriği değiştiren diğer durumlar (hata, önizleme). */
  signal: unknown;
}) {
  const [newReply, setNewReply] = useState(false);
  const [away, setAway] = useState(false);
  const scrolledOnceRef = useRef(false);
  const prevWorkingRef = useRef(false);
  const sentAtSeqRef = useRef<number | null>(null);
  const nearBottomRef = useRef(true);

  const scrollToBottom = useCallback(
    (smooth = true) => {
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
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
      if (userJustSent) sentAtSeqRef.current = lastSeq;
      scrollToBottom();
      return;
    }
    if (sentAtSeqRef.current !== null && lastSeq === sentAtSeqRef.current + 1) {
      sentAtSeqRef.current = null;
      scrollToBottom(false);
      return;
    }
    if (working) return;
    const frame = requestAnimationFrame(() => {
      if (fromBottom() > NEAR_BOTTOM_PX && !latestReplyInView()) setNewReply(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [lastSeq, working, signal]);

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
