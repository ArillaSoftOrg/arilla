"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { markLeagueResultSeenAction, markMpSeenAction } from "./actions.ts";
import styles from "./league.module.css";

/** Acik ekran gun/hafta degisince ve sekmeye donulunce sunucudan yeniden okur. */
export function LeagueRefresh({ nextDayAt }: { nextDayAt: string }) {
  const router = useRouter();
  useEffect(() => {
    const delay = Math.max(1_000, Date.parse(nextDayAt) - Date.now() + 1_000);
    const timer = setTimeout(() => router.refresh(), delay);
    const onVisible = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [nextDayAt, router]);
  return null;
}

/** Haftalik sonuc: bir kez gosterilir, kapatilabilir. */
export function WeeklyResult({ weekStart, message }: { weekStart: string; message: string }) {
  // Sunucu "goruldu" yazdiktan sonraki yenilemede mesaj bu ekrandan kaybolmaz.
  const [shown] = useState(message);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    void markLeagueResultSeenAction(weekStart).catch(() => {});
  }, [weekStart]);
  if (!open) return null;
  return (
    <div className={styles.weekly} role="status">
      <p>{shown}</p>
      <button type="button" className={styles.dismiss} onClick={() => setOpen(false)}>
        Kapat
      </button>
    </div>
  );
}

/** Kesinlesen MP kalemleri tek, kapatilabilir bildirimde. Kapatilinca bir daha gosterilmez. */
export function PointsNotice({
  count,
  total,
  lastId,
}: {
  count: number;
  total: number;
  lastId: number;
}) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className={styles.weekly} role="status">
      <p>
        {total} MP kazandın ({count} kalem).
      </p>
      <button
        type="button"
        className={styles.dismiss}
        onClick={() => {
          setOpen(false);
          void markMpSeenAction(lastId).catch(() => {});
        }}
      >
        Kapat
      </button>
    </div>
  );
}
