import { getReferralSummary, listHistory, readAppUrl } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { EmptyState, SearchIcon } from "@arilla/ui";
import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { HOME_COPY } from "../home-copy.ts";
import { toRecentProducts } from "../home-recent-products.ts";
import { DiscoverGrid } from "../kesfet/discover-grid.tsx";
import { requireUser } from "../lib/dal.ts";
import { readThemePreference } from "../lib/theme-cookie.ts";
import { recentToDiscoveryItems } from "../recent-discovery-items.ts";
import { ManageMenuClient } from "./manage-menu-client.tsx";
import styles from "./page.module.css";
import { ReferralLinkClient } from "./referral-link-client.tsx";
import { ThemeSettingClient } from "./theme-setting-client.tsx";

export const metadata: Metadata = {
  title: "Hesabım",
  robots: { index: false, follow: false },
};

/** Ürün aramasının gerçek giriş rotası (`apps/web/app/ara`): metin kutusu + fotoğraf/bağlantı eylemleri. */
const NEW_SEARCH_HREF = "/";
const RECENTS_LIMIT = 8;

/**
 * `/hesap` (karar 0060): sade profil sayfası. Profil kartı, davet bağlantısı
 * (ödül sayaçları ve metni arayüzde yok; mantık core'da durur) ve son gezilenler; altta görünüm (tema) seçimi (karar 0276). İzinler, veri indirme, geçmiş silme, arama hakkı
 * sayacı ve bülten tercihi bu sayfada YOKTUR; ilgili sunucu işlevleri yerinde
 * durur (veri indirme `/hesap/veri-indir`, geçmiş silme `/gecmis`).
 */
export default async function HesapPage() {
  const user = await requireUser();
  const db = getDatabase();
  const [referral, recents] = await Promise.all([
    getReferralSummary(db, user.id),
    listHistory(db, user.id, RECENTS_LIMIT),
  ]);

  const appUrl = readAppUrl();
  const invitePath = `/davet/${referral.code}`;
  const inviteUrl = appUrl ? new URL(invitePath, appUrl).toString() : invitePath;
  // Gösterilen metinde şema yok ("manicepte.com/davet/YS-49577"); panoya tam URL gider.
  const inviteDisplay = inviteUrl.replace(/^https?:\/\//, "");

  const accountLabel = user.email ?? "E-posta bağlı değil";
  const displayLabel = user.displayName?.trim() || "ManiCepte kullanıcısı";
  const avatarLabel = (displayLabel.charAt(0) || accountLabel.charAt(0) || "M").toLocaleUpperCase(
    "tr-TR",
  );
  const avatarPhotoStyle = user.avatarUrl
    ? ({ backgroundImage: `url(${JSON.stringify(user.avatarUrl)})` } satisfies CSSProperties)
    : undefined;

  return (
    <div className={styles.page}>
      <header className={styles.profileCard}>
        <span className={styles.avatar} aria-hidden="true">
          {user.avatarUrl ? (
            <span className={styles.avatarPhoto} style={avatarPhotoStyle} />
          ) : (
            avatarLabel
          )}
        </span>
        <div className={styles.identity}>
          <h1 className={styles.name}>{displayLabel}</h1>
          {/* 0025: telefonla ya da e-postasız Apple ile giren kullanıcıda e-posta yok. */}
          <p className={styles.email}>{accountLabel}</p>
        </div>
        <div className={styles.profileActions}>
          <Link href={NEW_SEARCH_HREF} className={styles.newSearch} aria-label="Yeni arama">
            <SearchIcon size={18} />
            <span className={styles.newSearchLabel}>Yeni arama</span>
          </Link>
          <ManageMenuClient />
        </div>
      </header>

      <div className={styles.content}>
        <section id="davet" className={styles.referral} aria-labelledby="hesap-davet">
          <h2 id="hesap-davet" className={styles.cardTitle}>
            Arkadaşlarınıza tavsiye edin
          </h2>
          <ReferralLinkClient url={inviteUrl} display={inviteDisplay} />
        </section>

        <section className={styles.recents} aria-labelledby="hesap-son">
          <h2 id="hesap-son" className={styles.cardTitle}>
            Son baktıkların
          </h2>
          {recents.length === 0 ? (
            <EmptyState title="Henüz bakılan ürün yok." />
          ) : (
            <DiscoverGrid
              items={recentToDiscoveryItems(toRecentProducts(recents), HOME_COPY.recentPriceLabel)}
              labelledBy="hesap-son"
              variant="fluid"
              priorityCount={0}
              trackClicks={false}
            />
          )}
        </section>
      </div>

      <ThemeSettingClient initialTheme={await readThemePreference()} />

      <p className={styles.footnote}>
        <Link href="/hesap/gizlilik" className={styles.footnoteLink}>
          Gizlilik tercihleri
        </Link>
        {" · "}
        <Link href="/hesap/oturumlar" className={styles.footnoteLink}>
          Oturumlar ve cihazlar
        </Link>
        {user.role === "moderator" || user.role === "admin" || !user.email ? null : (
          <>
            {" · "}
            <Link href="/hesap/sifre" className={styles.footnoteLink}>
              Şifre
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
