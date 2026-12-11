import { canAccessProduct, EARLY_ACCESS_PATH, EARLY_ACCESS_SIGNUP_PATH } from "@arilla/core";
import type { FooterGroup, HomeHeaderAppearance, HomeHeaderNavItem } from "@arilla/ui";
import { Container, HomeHeader, LibraryMenu, SiteFooter, SkipLink } from "@arilla/ui";
import type { ReactNode } from "react";
import { logoutAction } from "./cikis-actions.ts";
import { EARLY_ACCESS_COPY } from "./early-access-copy.ts";
import { HOME_COPY } from "./home-copy.ts";
import {
  compactEarlyAccessFooterGroups,
  earlyAccessFooterGroups,
  homeFooterGroups,
  legalFooterGroup,
  personalNavLinks,
  type SiteSectionLinks,
  SUBPAGE_SECTION_LINKS,
  siteNavItems,
} from "./home-footer-groups.ts";
import { clearLibraryAction, removeLibraryItemAction } from "./kutuphane/actions.ts";
import { LIBRARY_COPY } from "./kutuphane/library-copy.ts";
import { verifySession } from "./lib/dal.ts";
import { readThemePreference } from "./lib/theme-cookie.ts";
import styles from "./public-site-shell.module.css";
import { configuredSocialLinks, SITE_BRAND } from "./site-config.ts";
import { SocialMediaIcon } from "./social-media-icon.tsx";
import { ThemeToggleControl } from "./theme-toggle-client.tsx";

/** docs/design.md "Kalite tabanı": SkipLink'in hedefi, sayfada tek. */
const MAIN_ID = "icerik";

/**
 * Faz 8: public site kabugu - ana sayfa ile public alt sayfalar (`/kesfet`,
 * `/firsatlar`, `/ara`, `/giris`, `/urun/[slug]`, yasal sayfalar) ayni header
 * ve footer'i paylasir. Giris gerektiren hesap sayfalari (`/hesap`,
 * `/kaydettiklerim`, `/alarmlar`, `/gecmis`) da kabugu kullanir; oturum kapisi
 * her sayfanin kendisindedir. Yonetim sayfalari kullanmaz.
 *
 * Faz 1B: kabuk `SkipLink -> header -> <main id="icerik"> -> footer`
 * yapisinin tek sahibidir. `<main>` ve genis `Container` (yatay `--gutter`)
 * buradan gelir; sayfalar ikinci bir `<main>` veya kendi yatay kenar
 * boslugunu uretmez, daha dar genislik gerekiyorsa yalnizca
 * `max-width: var(--content-width-*)` kullanir. Kisa sayfalarda footer
 * ekranin altina yaslanir.
 */
/**
 * `aria-current="page"` icin: yalnizca `href`'i tam olarak su anki yola
 * esit olan linkler etkin sayilir (`/#nasil-calisir` gibi anchor'lar asla).
 * Yol cagirandan gelir - kabuk URL okumaz, istemci JS'i yok.
 */
function markCurrent<T extends { href: string }>(
  items: readonly T[],
  currentPath: string | undefined,
): readonly (T & { current?: boolean })[] {
  if (!currentPath) return items;
  return items.map((item) => (item.href === currentPath ? { ...item, current: true } : item));
}

export async function PublicSiteShell({
  links,
  currentPath,
  fullBleed = false,
  chrome = "site",
  showFooterSocial = true,
  compactFooter = false,
  footerVariant = "default",
  footerClassName,
  headerAppearance = "default",
  chatHeaderAction,
  children,
}: {
  links: SiteSectionLinks;
  /** Su anki route (orn. "/kesfet"); verilirse eslesen header/footer linki `aria-current` alir. */
  currentPath?: string;
  /** Editoryal sayfalar: icerik `Container` icine alinmaz, tam genislik bolumler sayfanin kendisindedir. */
  fullBleed?: boolean;
  /**
   * `chat`: sohbet calisma alani (`/sohbet/*`) - footer yok, ust cubuk yalin
   * ve yapiskan (menu + marka), icerik alani kalan yuksekligi doldurur.
   * Rota ince `layout.tsx`'i secer; baska sayfalar `site` kalir.
   */
  chrome?: "site" | "chat";
  /** A page-level social section can replace the compact footer group. */
  showFooterSocial?: boolean;
  /** Keeps the prelaunch landing footer concise without affecting other routes. */
  compactFooter?: boolean;
  /** Yalnizca header davranisi (prelaunch: hesap/admin baglantisi menude). Footer her
   *  sayfada ayni standart SiteFooter'dir (karar 0193). */
  footerVariant?: "default" | "prelaunch";
  /** Yalnizca bu sayfanin standart footer'i icin duzen sinifi. */
  footerClassName?: string;
  /** Ana sayfanin mobil fotograf hero'su icin ust cubuk sunumu. */
  headerAppearance?: HomeHeaderAppearance;
  /** Yalnizca `chat`: baslikta arama dugmesinin solundaki eylem (orn. Paylas, karar 0256). */
  chatHeaderAction?: ReactNode;
  children: ReactNode;
}) {
  const isChat = chrome === "chat";
  const user = await verifySession();
  // P2: lansman öncesi ürün kapalıyken (moderatör/yönetici hariç) ürün
  // bağlantıları gösterilmez; giriş eylemi "Erken erişime katıl" olur,
  // girişli normal kullanıcının hesap bağlantısı başarı ekranına gider.
  // Yalnızca görünüm: asıl kapı her ürün sayfasında `requireProductAccess`.
  const productAccess = canAccessProduct(user);
  const accountHref = user ? (productAccess ? "/hesap" : EARLY_ACCESS_PATH) : null;
  const accountLabel = productAccess ? HOME_COPY.navAccount : EARLY_ACCESS_COPY.navStatus;
  const loginLabel = productAccess ? HOME_COPY.loginLabel : EARLY_ACCESS_COPY.cta;
  const navItems: readonly HomeHeaderNavItem[] = productAccess
    ? markCurrent(siteNavItems(links), currentPath)
    : [];
  // Menu panelinin kisisel bolumu: yalnizca oturumu acik ve urune erisebilen
  // kullaniciya (lansman oncesi normal kullanici bu sayfalara giremez).
  const personalNavItems: readonly HomeHeaderNavItem[] =
    user && productAccess ? markCurrent(personalNavLinks(), currentPath) : [];
  // Lansman öncesi (karar 0043): anonim ziyaretçiye "Admin Girişi" bağlantısı
  // gösterilmez; yönetim girişi doğrudan /giris?next=/yonetim adresindendir.
  const footerSource = productAccess
    ? homeFooterGroups(links)
    : (compactFooter ? compactEarlyAccessFooterGroups : earlyAccessFooterGroups)(
        user
          ? [{ label: EARLY_ACCESS_COPY.navStatus, href: EARLY_ACCESS_PATH }]
          : [{ label: EARLY_ACCESS_COPY.cta, href: EARLY_ACCESS_SIGNUP_PATH }],
      );
  const footerGroups: readonly FooterGroup[] = footerSource.map((group) => ({
    ...group,
    links: markCurrent(group.links, currentPath),
  }));
  const legalGroup = legalFooterGroup();
  const footerLegalGroup: FooterGroup = {
    ...legalGroup,
    links: markCurrent(legalGroup.links, currentPath),
  };
  const socialLinks = configuredSocialLinks().map((social) => ({
    label: social.label,
    href: social.href,
    icon: <SocialMediaIcon network={social.network} />,
  }));
  const loginHref = productAccess ? "/giris" : EARLY_ACCESS_SIGNUP_PATH;
  const initialTheme = await readThemePreference();

  return (
    <div className={styles.shell}>
      <SkipLink targetId={MAIN_ID}>{HOME_COPY.skipToContent}</SkipLink>
      <HomeHeader
        brandLabel={SITE_BRAND}
        brandStatusLabel={HOME_COPY.betaLabel}
        navItems={navItems}
        navAriaLabel="Ana gezinme"
        variant={isChat ? "chat" : "site"}
        appearance={headerAppearance}
        chatHeaderAction={isChat ? chatHeaderAction : undefined}
        accountHref={accountHref}
        accountLabel={accountLabel}
        loginHref={loginHref}
        loginLabel={loginLabel}
        accountInMobileMenuOnly={footerVariant === "prelaunch" && !user}
        accountCurrent={currentPath === (accountHref ?? loginHref)}
        accountAvatarUrl={user?.avatarUrl ?? null}
        accountAvatarLabel={user?.displayName ?? user?.email ?? SITE_BRAND}
        // Rol doğrulanmış sunucu oturumundan gelir. Bağlantı görünürlüğü,
        // yönetim sayfalarındaki bağımsız yetki denetimlerinin yerine geçmez.
        libraryControl={
          user && productAccess ? (
            <LibraryMenu
              copy={LIBRARY_COPY}
              consentHref="/hesap"
              onRemove={removeLibraryItemAction}
              onClear={clearLibraryAction}
              triggerStyle="text"
              historyEndpoint="/api/sohbetler"
            />
          ) : undefined
        }
        themeControl={
          // Ana sayfanin fotograf hero'sunda tema dugmesi yok; diger sayfalarda durur.
          headerAppearance === "mobileHeroOverlay" ? undefined : (
            <ThemeToggleControl initialTheme={initialTheme} />
          )
        }
        themeControlLabel={HOME_COPY.themeToggleLabel}
        utilityLink={
          user?.role === "admin" ? { label: "Yönetim paneli", href: "/yonetim" } : undefined
        }
        utilityInMenuOnly={footerVariant === "prelaunch"}
        personalNavItems={personalNavItems}
        personalNavLabel={HOME_COPY.navPersonalTitle}
        accountName={user?.displayName ?? null}
        accountEmail={user?.email ?? null}
        logoutAction={user ? logoutAction : undefined}
        logoutLabel={HOME_COPY.signOutShort}
      />
      {/* tabIndex -1: SkipLink'ten sonra odak tum tarayicilarda ana icerige tasinir. */}
      <main
        id={MAIN_ID}
        tabIndex={-1}
        data-chrome={isChat ? "chat" : undefined}
        className={isChat ? `${styles.main} ${styles.mainChat}` : styles.main}
      >
        {fullBleed ? (
          children
        ) : (
          <Container
            size={isChat ? "standard" : "wide"}
            className={isChat ? styles.chatContainer : undefined}
          >
            {children}
          </Container>
        )}
      </main>
      {/* Tek footer (karar 0193): her public sayfa ayni SiteFooter'i kullanir. */}
      {isChat ? null : (
        <SiteFooter
          className={footerClassName}
          brandLabel={SITE_BRAND}
          groups={footerGroups}
          legalGroup={footerLegalGroup}
          socialGroup={
            showFooterSocial
              ? { title: HOME_COPY.footerSocialGroupTitle, links: socialLinks }
              : undefined
          }
          copyrightLabel={`© ${new Date().getFullYear()} ${SITE_BRAND}`}
        />
      )}
    </div>
  );
}

/** Public alt sayfalar: bolum linkleri ana sayfaya doner (`/#nasil-calisir`, ...). */
export function SubpageShell({
  currentPath,
  fullBleed,
  chrome,
  chatHeaderAction,
  children,
}: {
  /** Bkz. `PublicSiteShell.currentPath` - route'un ince `layout.tsx`'i verir. */
  currentPath?: string;
  fullBleed?: boolean;
  chrome?: "site" | "chat";
  chatHeaderAction?: ReactNode;
  children: ReactNode;
}) {
  return (
    <PublicSiteShell
      links={SUBPAGE_SECTION_LINKS}
      currentPath={currentPath}
      fullBleed={fullBleed}
      chrome={chrome}
      chatHeaderAction={chatHeaderAction}
    >
      {children}
    </PublicSiteShell>
  );
}
