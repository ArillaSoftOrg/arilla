import { getReferralSummary, listHistory, readAppUrl } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { Button, EmptyState, LibraryMenu, SearchIcon } from "@arilla/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { logoutAction } from "../cikis-actions.ts";
import { SavedProductsProvider } from "../favorites/saved-products.tsx";
import { HOME_COPY } from "../home-copy.ts";
import { toRecentProducts } from "../home-recent-products.ts";
import { DiscoverGrid } from "../kesfet/discover-grid.tsx";
import { CHAT_DELETE_COPY, LIBRARY_COPY } from "../kutuphane/library-copy.ts";
import { requireUser } from "../lib/dal.ts";
import { readThemePreference } from "../lib/theme-cookie.ts";
import { recentToDiscoveryItems } from "../recent-discovery-items.ts";
import { deleteConversationAction } from "../sohbet/delete-action.ts";
import account from "./account.module.css";
import { ACCOUNT_SECTIONS, Avatar, accountIdentity } from "./account-sections.tsx";
import { Icon, type IconName, IconTile, Section } from "./account-ui.tsx";
import { LeagueCard } from "./ligim/league-card.tsx";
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

const SHORTCUTS = [
  { href: "/kaydettiklerim", label: "Kaydettiklerim", hint: "Sakladığın ürünler", icon: "heart" },
  { href: "/alarmlar", label: "Alarmlarım", hint: "Fiyat alarmların", icon: "bell" },
  { href: "/gecmis", label: "Geçmişim", hint: "Gezdiğin ürünler", icon: "clock" },
] as const satisfies readonly { href: string; label: string; hint: string; icon: IconName }[];

function ShortcutBody({ label, hint, icon }: { label: string; hint: string; icon: IconName }) {
  return (
    <>
      <IconTile name={icon} highlight />
      <span>
        <span className={styles.shortcutTitle}>{label}</span>
        <span className={styles.shortcutHint}>{hint}</span>
      </span>
    </>
  );
}

/**
 * `/hesap` (karar 0060, 0378): kullanıcı merkezi. Sıra: kimlik, alışveriş kısayolları, (mobilde
 * ayar menüsü), son bakılanlar, davet; görünüm ve mobil çıkış çizgiyle ayrılmış en altta. Puan/lig
 * gibi gelecek bölümler kimlik ile kısayollar arasına kendi `Section`'ıyla eklenir; henüz olmayan
 * özellik için yer tutucu çizilmez.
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
  const identity = accountIdentity(user);

  return (
    <>
      <header className={styles.profile}>
        <Avatar identity={identity} large />
        <div className={styles.profileText}>
          <h1 className={account.title}>{identity.name}</h1>
          <p className={account.lead}>{identity.email}</p>
        </div>
        <Link href={NEW_SEARCH_HREF} className={styles.newSearch}>
          <SearchIcon size={18} />
          Yeni arama
        </Link>
      </header>

      <LeagueCard userId={user.id} />

      <Section id="hesap-alisveris" title="Alışverişin">
        <ul className={styles.shortcuts}>
          {SHORTCUTS.map((item) => (
            <li key={item.href}>
              <Link href={item.href} className={styles.shortcut}>
                <ShortcutBody {...item} />
              </Link>
            </li>
          ))}
          <li>
            <LibraryMenu
              copy={LIBRARY_COPY}
              deletion={{ copy: CHAT_DELETE_COPY, action: deleteConversationAction }}
              className={styles.libraryRoot}
              triggerClassName={styles.libraryTrigger}
              triggerContent={
                <ShortcutBody label={LIBRARY_COPY.trigger} hint="Araştırmaların" icon="library" />
              }
            />
          </li>
        </ul>
      </Section>

      <div className={account.mobileOnly}>
        <Section id="hesap-ayarlar" title="Ayarlar">
          <ul className={account.panel}>
            {ACCOUNT_SECTIONS.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={account.row}>
                  <IconTile name={item.icon} />
                  <span className={account.rowText}>
                    <span className={account.rowTitle}>{item.label}</span>
                    <span className={account.rowMeta}>{item.hint}</span>
                  </span>
                  <Icon name="chevron" size={18} />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Section
        id="hesap-son"
        title="Son baktıkların"
        className={styles.recents}
        action={
          recents.length === 0 ? null : (
            <Link href="/gecmis" className={account.headLink}>
              Tümünü gör
            </Link>
          )
        }
      >
        {recents.length === 0 ? (
          <EmptyState title="Henüz bakılan ürün yok." />
        ) : (
          <SavedProductsProvider signedIn={Boolean(user)}>
            <DiscoverGrid
              items={recentToDiscoveryItems(toRecentProducts(recents), HOME_COPY.recentPriceLabel)}
              labelledBy="hesap-son"
              layout="carousel"
              priorityCount={0}
            />
          </SavedProductsProvider>
        )}
      </Section>

      <Section id="hesap-davet" title="Arkadaşlarınıza tavsiye edin">
        <ReferralLinkClient url={inviteUrl} display={inviteDisplay} />
      </Section>

      <div className={styles.settings}>
        <ThemeSettingClient initialTheme={await readThemePreference()} />
        <form action={logoutAction} className={`${styles.logout} ${account.mobileOnly}`}>
          <Button type="submit" variant="secondary" shape="pill" fullWidth>
            Çıkış yap
          </Button>
        </form>
      </div>
    </>
  );
}
