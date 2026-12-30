"use client";

import { useEffect } from "react";

/** Etkileşim sürdükçe en fazla bu aralıkla bildirilir (hareketsizlik sınırı 24 saat). */
const REPORT_INTERVAL_MS = 5 * 60 * 1000;
const EVENTS = ["pointerdown", "keydown", "input"] as const;

/**
 * Konsoldaki gerçek form etkileşimini sunucuya bildirir (karar 0361). Zamanlayıcı ya da yoklama
 * YOKTUR: açık bırakılan sekme etkinlik sayılmaz. Betikle üretilen olaylar (`isTrusted=false`)
 * sayılmaz.
 */
export function AdminActivity() {
  useEffect(() => {
    let reportedAt = 0;
    const report = (event: Event) => {
      if (!event.isTrusted || Date.now() - reportedAt < REPORT_INTERVAL_MS) return;
      reportedAt = Date.now();
      // Başarısız bildirim (ağ) bir sonraki etkileşimde yeniden denenir.
      fetch("/api/yonetim/etkinlik", { method: "POST", keepalive: true }).then(
        (response) => {
          if (!response.ok) reportedAt = 0;
        },
        () => {
          reportedAt = 0;
        },
      );
    };
    for (const name of EVENTS) document.addEventListener(name, report, true);
    return () => {
      for (const name of EVENTS) document.removeEventListener(name, report, true);
    };
  }, []);
  return null;
}
