"use client";

import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Badge } from "./Badge.tsx";
import { Container } from "./Container.tsx";
import { HeaderPillLink } from "./HeaderPill.tsx";
import styles from "./HomeHeader.module.css";
import {
  ChevronRightIcon,
  CloseIcon,
  LogoutIcon,
  NewSearchIcon,
  SearchIcon,
  TrendingDownIcon,
} from "./icons.tsx";
import { VisuallyHidden } from "./VisuallyHidden.tsx";

export interface HomeHeaderNavItem {
  label: string;
  href: string;
  /** Decorative mark before the label. */
  icon?: "trendingDown" | undefined;
  /**
   * Bu oge su anki sayfaysa `true` - `aria-current="page"` ve gorsel etkin
   * durum. Cagiran taraf hesaplar (bilesen istemci JS'i veya URL okumaz);
   * verilmezse oge etkin sayilmaz.
   */
  current?: boolean;
}

export type HomeHeaderAppearance = "default" | "mobileHeroOverlay";

export interface HomeHeaderProps {
  brandLabel: string;
  /** Marka yaninda gorunen surum durumu (orn. Beta). */
  brandStatusLabel?: string;
  brandHref?: string;
  /** Marka yazisinin yaninda gosterilecek küçük logo/isaret. */
  brandLogoSrc?: string;
  /** Yalnizca gercek bir route/anchor'i olan ogeler - dead link uretilmez, filtreleme cagiran tarafta yapilir. */
  navItems: readonly HomeHeaderNavItem[];
  navAriaLabel: string;
  /** null ise oturum yok, "Giris yap" gosterilir. */
  accountHref: string | null;
  accountLabel: string;
  loginHref: string;
  loginLabel: string;
  /** Birincil hesap/giris eylemini dar mobil cubukta gizler; menu panelinde tutar. */
  accountInMobileMenuOnly?: boolean;
  /** Hesap/giris linki su anki sayfaysa `true` (orn. `/giris`). */
  accountCurrent?: boolean;
  /** Oturum acik kullanici icin hesap linkinde gosterilecek profil fotografi. */
  accountAvatarUrl?: string | null;
  /** Fotograf yoksa avatar icindeki kisa etiket. */
  accountAvatarLabel?: string;
  /**
   * Istege bagli ikincil, sade baglanti (orn. lansman oncesi "Admin
   * Girişi"). Birincil eylem degildir: masaustunde hesap dugmesinin solunda
   * duz metin, telefonda menu panelinde.
   */
  utilityLink?: { label: string; href: string };
  /** Yardimci baglantiyi ust cubukta gizler; menu panelinde erisilebilir tutar. */
  utilityInMenuOnly?: boolean;
  /**
   * Karar 0092: tema kontrolu (cagiran saglar; tercih/kalicilik apps/web'de).
   * 640px ve ustunde cubukta hesap alaninin solunda (sohbet varyantinda da);
   * altinda cubuk yalin kalir, kontrol menu panelinde bir satirdir. Iki ornek
   * ayni durumu okur.
   */
  themeControl?: ReactNode;
  /** Karar 0217: Kutuphane menusu (cagiran saglar; yalniz oturumlu ve urune erisebilen kullanici). */
  libraryControl?: ReactNode;
  /**
   * Yalnizca `chat` varyanti: arama dugmesinin solunda gosterilen eylem (orn. Paylas).
   * Bos/verilmezse cizilmez.
   */
  chatHeaderAction?: ReactNode;
  /** Yalnizca `chat`: "Yeni arama" kapsulu (mevcut sohbeti silmez; ana sayfadaki arama kutusuna gider). */
  newSearchHref?: string;
  newSearchLabel?: string;
  /** Paneldeki tema satirinin gorunur etiketi (dugmenin kendi adi zaten var). */
  themeControlLabel?: string;
  /**
   * `chat`: sohbet calisma alani. Cubukta yalnizca menu dugmesi + marka kalir
   * (nav, hesap, yardimci link hamburger panelinde); cubuk yapiskandir ve
   * kaydirilinca ~%20 kuculur. Varsayilan `site` davranisi degismez.
   */
  variant?: "site" | "chat";
  /** Ana sayfanin mobil fotograf hero'sunda seffaf, yuksek kontrastli ust cubuk. */
  appearance?: HomeHeaderAppearance;
  /**
   * Menu panelinin kisisel bolumu (orn. Kaydettiklerim, Alarmlarım,
   * Geçmişim). Yalnizca oturumu acik ve urune erisebilen kullanici icin
   * verilir; cagiran filtreler. Bos/verilmezse bolum cizilmez.
   */
  personalNavItems?: readonly HomeHeaderNavItem[];
  /** Kisisel bolumun basligi ve `nav` etiketi. */
  personalNavLabel?: string;
  /** Panelin alt hesap alaninda gorunen ad (yoksa e-posta, yoksa `accountLabel`). */
  accountName?: string | null;
  /** Hesap alaninda adin altindaki ikincil satir. */
  accountEmail?: string | null;
  /**
   * Verilirse hesap alaninda kucuk "Çıkış" dugmesi: mevcut cikis server
   * action'i (duz form POST; JS'siz de calisir).
   */
  logoutAction?: () => void | Promise<void>;
  logoutLabel?: string;
}

/** Kompakt moda gecis ve donus esikleri (px); aradaki fark titremeyi onler. */

export type HeaderWidth = "wide" | "mid" | "compact" | "narrow" | "tiny";

/** Sohbet cubugu genislik kovasi (karar 0284): wide >= 880, mid >= 640, compact >= 440, narrow >= 360. */
export function widthBucket(px: number): HeaderWidth {
  if (px >= 880) return "wide";
  if (px >= 640) return "mid";
  if (px >= 440) return "compact";
  if (px >= 360) return "narrow";
  return "tiny";
}

/**
 * docs/pages.md "/": "Logo + üst çubuk". Sol wordmark, orta/sol nav, sag
 * auth durumu. Framework-agnostik duz `<a>` - ProductCard ile ayni desen.
 * Public site kabugunun (ana sayfa + public alt sayfalar) ortak ust cubugu.
 *
 * Faz 1B duzeni korunur: 640px altinda ana nav gizlenir; hamburger dugmesi
 * ayni linkleri soldan acilan mobil panelde sunar.
 */
export function HomeHeader({
  brandLabel,
  brandStatusLabel,
  brandHref = "/",
  brandLogoSrc,
  navItems,
  navAriaLabel,
  accountHref,
  accountLabel,
  loginHref,
  loginLabel,
  accountInMobileMenuOnly = false,
  accountCurrent = false,
  accountAvatarUrl,
  accountAvatarLabel,
  themeControl,
  libraryControl,
  chatHeaderAction,
  newSearchHref = "/",
  newSearchLabel = "Yeni arama",
  themeControlLabel,
  utilityLink,
  utilityInMenuOnly = false,
  variant = "site",
  appearance = "default",
  personalNavItems = [],
  personalNavLabel,
  accountName,
  accountEmail,
  logoutAction,
  logoutLabel,
}: HomeHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const [width, setWidth] = useState<HeaderWidth | null>(null);
  const menuId = useId();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLElement>(null);
  const wasOpenRef = useRef(false);
  const accountText = accountHref ? accountLabel : loginLabel;
  const accountUrl = accountHref ?? loginHref;
  const mobileMenuTabIndex = menuOpen ? undefined : -1;
  const hasSignedInAccount = accountHref !== null;
  const drawerName = accountName?.trim() || accountEmail?.trim() || accountLabel;
  const drawerEmail =
    accountEmail?.trim() && accountEmail.trim() !== drawerName ? accountEmail : null;
  const avatarFallback = (accountAvatarLabel?.trim().charAt(0) || accountText.charAt(0) || "M")
    .toLocaleUpperCase("tr-TR")
    .slice(0, 1);
  const brandLogoStyle = brandLogoSrc
    ? ({ backgroundImage: `url(${JSON.stringify(brandLogoSrc)})` } satisfies CSSProperties)
    : undefined;
  const accountAvatarStyle = accountAvatarUrl
    ? ({ backgroundImage: `url(${JSON.stringify(accountAvatarUrl)})` } satisfies CSSProperties)
    : undefined;

  // Yalnizca sohbet varyanti: duzen viewport'a degil cubugun gercek genisligine gore kovalanir.
  useEffect(() => {
    const node = headerRef.current;
    if (variant !== "chat" || !node) return;
    const update = () => setWidth(widthBucket(node.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [variant]);

  // Panel acilinca odak kapat dugmesine, kapaninca menu dugmesine doner.
  useEffect(() => {
    if (menuOpen) {
      wasOpenRef.current = true;
      closeButtonRef.current?.focus({ preventScroll: true });
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      menuButtonRef.current?.focus({ preventScroll: true });
    }
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const menu = menuRef.current;
    if (!menu) return;
    const previousOverflow = document.body.style.overflow;
    // Hide the background from keyboard and assistive technology while open.
    const background: { element: HTMLElement; inert: boolean }[] = [];
    let branch: HTMLElement = menu.parentElement ?? menu;
    while (branch.parentElement) {
      for (const sibling of branch.parentElement.children) {
        if (sibling !== branch && sibling instanceof HTMLElement) {
          background.push({ element: sibling, inert: sibling.inert });
          sibling.inert = true;
        }
      }
      branch = branch.parentElement;
      if (branch === document.body) break;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenuOpen(false);
        return;
      }
      if (event.key !== "Tab" || !menu) return;
      const items = Array.from(
        menu.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex]"),
      ).filter(
        (element) =>
          element.tabIndex >= 0 &&
          !element.matches(":disabled") &&
          !element.closest("[inert]") &&
          element.getClientRects().length > 0,
      );
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        menu.focus();
      } else if (
        event.shiftKey &&
        (document.activeElement === first || !menu.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !menu.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      for (const { element, inert } of background) element.inert = inert;
    };
  }, [menuOpen]);

  return (
    <header
      ref={headerRef}
      className={styles.header}
      data-variant={variant}
      data-width={variant === "chat" && width ? width : undefined}
      data-appearance={appearance}
    >
      <Container size="wide" className={styles.inner}>
        <button
          ref={menuButtonRef}
          type="button"
          className={styles.menuButton}
          aria-label={menuOpen ? "Menüyü kapat" : "Menüyü aç"}
          aria-controls={menuId}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((isOpen) => !isOpen)}
        >
          <span className={styles.menuIcon} aria-hidden="true" />
        </button>

        <a href={brandHref} className={styles.brand}>
          {brandLogoSrc ? (
            <span className={styles.brandLogo} style={brandLogoStyle} aria-hidden="true" />
          ) : null}
          <span className={styles.brandName}>
            <span className={styles.brandText}>{brandLabel}</span>
            {brandStatusLabel ? (
              <Badge tone="brand" className={styles.brandStatus}>
                {brandStatusLabel}
              </Badge>
            ) : null}
          </span>
        </a>

        {navItems.length > 0 ? (
          <nav aria-label={navAriaLabel} className={styles.nav}>
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className={styles.navLink}
                aria-current={item.current ? "page" : undefined}
              >
                {item.icon ? <TrendingDownIcon className={styles.navIcon} size={16} /> : null}
                <span data-reserve-label={item.label}>{item.label}</span>
              </a>
            ))}
          </nav>
        ) : null}

        {libraryControl && variant !== "chat" ? (
          <div className={styles.librarySlot}>{libraryControl}</div>
        ) : null}

        {themeControl ? <div className={styles.themeSlot}>{themeControl}</div> : null}

        {utilityLink && !utilityInMenuOnly ? (
          <a href={utilityLink.href} className={styles.utility}>
            {utilityLink.label}
          </a>
        ) : null}

        <a
          href={accountUrl}
          className={hasSignedInAccount ? styles.accountAvatar : styles.account}
          data-mobile-menu-only={accountInMobileMenuOnly ? "true" : undefined}
          aria-current={accountCurrent ? "page" : undefined}
          aria-label={hasSignedInAccount ? accountText : undefined}
        >
          {hasSignedInAccount ? (
            <span className={styles.accountAvatarImage} style={accountAvatarStyle}>
              {accountAvatarUrl ? null : avatarFallback}
            </span>
          ) : (
            accountText
          )}
        </a>
        {variant === "chat" ? (
          <div className={styles.chatActions}>
            {chatHeaderAction}
            <HeaderPillLink
              href={newSearchHref}
              icon={
                <>
                  {/* Masaüstü "+", telefon büyüteç (karar 0303); ikisi de aynı bağlantıdır. */}
                  <span className={styles.newSearchPlus}>
                    <NewSearchIcon />
                  </span>
                  <span className={styles.newSearchLens}>
                    <SearchIcon size={18} />
                  </span>
                </>
              }
              label={newSearchLabel}
            />
            {libraryControl}
            <a
              href={accountUrl}
              className={styles.chatAvatar}
              aria-label={hasSignedInAccount ? accountText : loginLabel}
            >
              <span className={styles.accountAvatarImage} style={accountAvatarStyle}>
                {accountAvatarUrl ? null : avatarFallback}
              </span>
            </a>
          </div>
        ) : null}
      </Container>

      <div className={styles.mobileMenuLayer} data-open={menuOpen ? "true" : "false"}>
        <button
          type="button"
          className={styles.mobileMenuScrim}
          aria-label="Menüyü kapat"
          aria-hidden="true"
          tabIndex={-1}
          onClick={() => setMenuOpen(false)}
        />
        {/* Karar: panel uc bolge - ust (marka + kapat), kaydirilabilir govde
            (gezinme, kisisel bolum, yardimci link, tema) ve altta sabit hesap
            alani. Kapaliyken `inert`: odak ve ekran okuyucu disarida. */}
        <aside
          ref={menuRef}
          id={menuId}
          role="dialog"
          aria-modal={menuOpen ? true : undefined}
          tabIndex={-1}
          className={styles.mobileMenu}
          aria-label={navAriaLabel}
          aria-hidden={!menuOpen}
          inert={!menuOpen}
        >
          <div className={styles.mobileMenuHeader}>
            <a
              href={brandHref}
              className={styles.mobileBrand}
              tabIndex={mobileMenuTabIndex}
              onClick={() => setMenuOpen(false)}
            >
              {brandLogoSrc ? (
                <span
                  className={styles.mobileBrandLogo}
                  style={brandLogoStyle}
                  aria-hidden="true"
                />
              ) : null}
              <span className={styles.brandName}>
                <span>{brandLabel}</span>
                {brandStatusLabel ? (
                  <Badge tone="brand" className={styles.brandStatus}>
                    {brandStatusLabel}
                  </Badge>
                ) : null}
              </span>
            </a>
            <button
              ref={closeButtonRef}
              type="button"
              className={styles.closeButton}
              aria-label="Menüyü kapat"
              tabIndex={mobileMenuTabIndex}
              onClick={() => setMenuOpen(false)}
            >
              <CloseIcon size={22} />
            </button>
          </div>

          <div className={styles.drawerBody}>
            {navItems.length > 0 ? (
              <nav className={styles.mobileNav} aria-label={navAriaLabel}>
                {navItems.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    className={styles.mobileNavLink}
                    aria-current={item.current ? "page" : undefined}
                    tabIndex={mobileMenuTabIndex}
                    onClick={() => setMenuOpen(false)}
                  >
                    {item.icon ? <TrendingDownIcon className={styles.navIcon} size={18} /> : null}
                    <span data-reserve-label={item.label}>{item.label}</span>
                  </a>
                ))}
              </nav>
            ) : null}

            {hasSignedInAccount && personalNavItems.length > 0 ? (
              <nav className={styles.personalNav} aria-label={personalNavLabel}>
                {personalNavLabel ? (
                  <p className={styles.personalTitle} aria-hidden="true">
                    {personalNavLabel}
                  </p>
                ) : null}
                {personalNavItems.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    className={styles.personalLink}
                    aria-current={item.current ? "page" : undefined}
                    tabIndex={mobileMenuTabIndex}
                    onClick={() => setMenuOpen(false)}
                  >
                    <span data-reserve-label={item.label}>{item.label}</span>
                  </a>
                ))}
              </nav>
            ) : null}

            {utilityLink ? (
              <a
                href={utilityLink.href}
                className={styles.mobileUtilityLink}
                data-in-bar={utilityInMenuOnly ? undefined : "true"}
                tabIndex={mobileMenuTabIndex}
                onClick={() => setMenuOpen(false)}
              >
                {utilityLink.label}
              </a>
            ) : null}

            {themeControl ? (
              <div className={styles.mobileTheme}>
                {themeControlLabel ? (
                  <span className={styles.mobileThemeLabel} aria-hidden="true">
                    {themeControlLabel}
                  </span>
                ) : null}
                {themeControl}
              </div>
            ) : null}
          </div>

          <div className={styles.drawerAccount}>
            {hasSignedInAccount ? (
              <>
                <a
                  href={accountUrl}
                  className={styles.drawerAccountLink}
                  aria-current={accountCurrent ? "page" : undefined}
                  tabIndex={mobileMenuTabIndex}
                  onClick={() => setMenuOpen(false)}
                >
                  <span className={styles.drawerAccountAvatar} style={accountAvatarStyle}>
                    {accountAvatarUrl ? null : avatarFallback}
                  </span>
                  <span className={styles.drawerAccountText}>
                    <VisuallyHidden>{accountText}: </VisuallyHidden>
                    <span className={styles.drawerAccountName}>{drawerName}</span>
                    {drawerEmail ? (
                      <span className={styles.drawerAccountEmail}>{drawerEmail}</span>
                    ) : null}
                  </span>
                  <ChevronRightIcon size={18} className={styles.drawerAccountChevron} />
                </a>
                {logoutAction && logoutLabel ? (
                  <form action={logoutAction} className={styles.drawerLogoutForm}>
                    <button
                      type="submit"
                      className={styles.drawerLogout}
                      tabIndex={mobileMenuTabIndex}
                    >
                      <LogoutIcon size={16} />
                      {logoutLabel}
                    </button>
                  </form>
                ) : null}
              </>
            ) : (
              <a
                href={accountUrl}
                className={styles.drawerLogin}
                aria-current={accountCurrent ? "page" : undefined}
                tabIndex={mobileMenuTabIndex}
                onClick={() => setMenuOpen(false)}
              >
                {accountText}
              </a>
            )}
          </div>
        </aside>
      </div>
    </header>
  );
}
