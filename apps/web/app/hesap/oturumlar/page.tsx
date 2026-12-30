import { listOwnSessions, type OwnSession, sessionConfirmationFor } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import type { Metadata } from "next";
import { requireUser } from "../../lib/dal.ts";
import { PageHeader } from "../account-ui.tsx";
import { numberSameNames } from "./session-names.ts";
import { type SessionRow, SessionsClient } from "./sessions-client.tsx";

export const metadata: Metadata = {
  title: "Oturumlar ve cihazlar",
  robots: { index: false, follow: false },
};

const BROWSERS = {
  chrome: "Chrome",
  safari: "Safari",
  firefox: "Firefox",
  edge: "Edge",
  samsung: "Samsung Internet",
  opera: "Opera",
  other: null,
} as const;

const DEVICES = {
  mobile: "Telefon",
  tablet: "Tablet",
  desktop: "Bilgisayar",
  other: null,
} as const;

const DATE = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Istanbul",
});

function toRow(item: OwnSession): SessionRow {
  const browser = item.mobileApp
    ? "ManiCepte uygulaması"
    : item.browserFamily && BROWSERS[item.browserFamily];
  const device = item.deviceClass && DEVICES[item.deviceClass];
  return {
    ref: item.ref,
    icon: item.mobileApp
      ? "app"
      : item.deviceClass === "mobile" || item.deviceClass === "tablet"
        ? "phone"
        : "laptop",
    current: item.current,
    name: [browser, device].filter(Boolean).join(" · ") || "Bilinmeyen cihaz",
    lastUsed: DATE.format(item.lastUsedAt),
    signedIn: DATE.format(item.signedInAt),
  };
}

/**
 * `/hesap/oturumlar` (karar 0370): kullanıcının geçerli oturumları. İstemciye satır kimliği, token,
 * IP ya da ham user agent GİTMEZ.
 */
export default async function OturumlarPage() {
  const user = await requireUser();
  const db = getDatabase();
  const [sessions, confirmation] = await Promise.all([
    listOwnSessions(db, user),
    sessionConfirmationFor(db, user),
  ]);

  return (
    <>
      <PageHeader
        title="Oturumlar ve cihazlar"
        lead="Hesabının açık olduğu cihaz ve tarayıcılar. Tanımadığın bir oturum görürsen sonlandır."
      />
      <SessionsClient
        sessions={numberSameNames(sessions.map(toRow), sessions)}
        confirmation={confirmation}
      />
    </>
  );
}
