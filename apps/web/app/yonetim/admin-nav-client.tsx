"use client";

import { Button, CloseIcon } from "@arilla/ui";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import styles from "./admin.module.css";
import { NavIcon } from "./admin-icons.tsx";
import { activeNavHref } from "./admin-nav.ts";
import { COLLECTION_PAGE_PATH } from "./katalog/toplama/document-load.ts";

export interface AdminNavTab {
  href: string;
  label: string;
  description?: string;
  children?: readonly { href: string; label: string }[];
}

/** Menü satırı. `href` kullanıcının açabildiği ilk sayfadır. */
export interface AdminNavLink {
  href: string;
  label: string;
  description?: string;
  ownTabs?: boolean;
  tabs: AdminNavTab[];
}

export interface AdminNavSection {
  label: string;
  items: AdminNavLink[];
}

/** Adresi kapsayan en özel sayfa; `child` adlandırılmış alt yoldur. */
function activeEntry(sections: AdminNavSection[], pathname: string) {
  const entries = sections.flatMap((section) =>
    section.items.flatMap((row) =>
      row.tabs.flatMap((tab) => [
        { section, row, tab, href: tab.href, child: undefined as string | undefined },
        ...(tab.children ?? []).map((child) => ({
          section,
          row,
          tab,
          href: child.href,
          child: child.label as string | undefined,
        })),
      ]),
    ),
  );
  const href = activeNavHref(
    entries.map((entry) => entry.href),
    pathname,
  );
  return entries.find((entry) => entry.href === href) ?? null;
}

/**
 * Birden fazla sayfası olan satırın sekmeleri. Yalnız sekme sayfalarının kendisinde görünür;
 * ayrıntı sayfalarında konum yolu yeter.
 */
export function AdminSubTabs({ sections }: { sections: AdminNavSection[] }) {
  const pathname = usePathname();
  const active = activeEntry(sections, pathname);
  if (!active || active.row.ownTabs || active.row.tabs.length < 2) return null;
  if (active.tab.href !== pathname) return null;
  return (
    <nav className={`${styles.tabs} ${styles.subTabs}`} aria-label={active.row.label}>
      {active.row.tabs.map((tab) => {
        const current = tab.href === active.tab.href;
        const props = {
          href: tab.href,
          className: current ? `${styles.tab} ${styles.tabActive}` : styles.tab,
          "aria-current": current ? ("page" as const) : undefined,
        };
        // Katalog toplama belge yüklemesi ister (CSP başlığı, karar 0117).
        return tab.href === COLLECTION_PAGE_PATH ? (
          <a key={tab.href} {...props}>
            {tab.label}
          </a>
        ) : (
          <Link key={tab.href} {...props}>
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Gezinme sürerken tıklanan bağlantının yanında sabit boyutlu nokta (düzen
 * kaymaz). Yönetim sayfaları dinamiktir ve rota düzeyi `loading.tsx` yoktur
 * (yetkisiz isteğin 404 durumu korunur, karar 0083); geri bildirim buradan.
 */
function PendingHint() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden="true"
      className={pending ? `${styles.navPending} ${styles.navPendingOn}` : styles.navPending}
    />
  );
}

function NavItemLink({
  item,
  active,
  icon,
}: {
  item: AdminNavLink;
  active: boolean;
  /** Yalnız başlıksız grup bağlantısı (Genel bakış) simge taşır. */
  icon?: string;
}) {
  // Katalog toplama sayfasinin kaynak magaza izni CSP basligindadir; tarayici CSP'yi yalniz
  // belge yuklenirken uygular. Bu yuzden bu sayfaya istemci gecisi degil, tam yukleme (karar 0117).
  if (item.href === COLLECTION_PAGE_PATH) {
    return (
      <a
        href={item.href}
        className={active ? `${styles.navLink} ${styles.navLinkActive}` : styles.navLink}
        aria-current={active ? "page" : undefined}
      >
        {icon ? <NavIcon group={icon} className={styles.navIcon} /> : null}
        <span className={styles.navText}>
          <span>{item.label}</span>
          {item.description ? <span className={styles.navDesc}>{item.description}</span> : null}
        </span>
        <span aria-hidden="true" className={styles.navPending} />
      </a>
    );
  }
  return (
    <Link
      href={item.href}
      className={active ? `${styles.navLink} ${styles.navLinkActive}` : styles.navLink}
      aria-current={active ? "page" : undefined}
    >
      {/* Açıklama: masaüstünde ekran okuyucuya, çekmecede (dokunmatik) görünür metin.
          `title` kullanılmaz: dokunmatikte ve klavyede görünmez. */}
      {icon ? <NavIcon group={icon} className={styles.navIcon} /> : null}
      <span className={styles.navText}>
        <span>{item.label}</span>
        {item.description ? <span className={styles.navDesc}>{item.description}</span> : null}
      </span>
      <PendingHint />
    </Link>
  );
}

/**
 * Yan menü (docs/decisions/0083). Liste sunucuda yetkiye göre süzülür
 * (layout); bu bileşen yalnızca etkin bağlantıyı işaretler (en özel eşleşme,
 * `activeNavHref`) ve grupları katlar. Gruplar yerel `<details>`: klavye ve
 * ekran okuyucu desteği tarayıcıdan. Varsayılan: yalnızca etkin sayfanın
 * grubu açık (karar 0084), diğerleri kapalı ve elle açılıp kapanır.
 * Katlama durumu saklanmaz (tarayıcı deposu yok); oturum içinde layout
 * yeniden çizilmediği için gezinmede korunur.
 */
export function AdminNavClient({ sections }: { sections: AdminNavSection[] }) {
  const pathname = usePathname();
  const activeHref = activeEntry(sections, pathname)?.row.href ?? null;
  return (
    <nav aria-label="Yönetim" className={styles.navSections}>
      {sections.map((section) => {
        const only = section.items.length === 1 ? section.items[0] : undefined;
        // Tek öğeli ve aynı adlı grup (Genel bakış): başlıksız düz bağlantı.
        if (only && only.label === section.label) {
          return (
            <div key={section.label} className={styles.navSection}>
              <ul className={styles.navList}>
                <li>
                  <NavItemLink item={only} active={only.href === activeHref} icon={section.label} />
                </li>
              </ul>
            </div>
          );
        }
        return (
          <NavGroup
            key={section.label}
            section={section}
            activeHref={activeHref}
            containsActive={section.items.some((item) => item.href === activeHref)}
          />
        );
      })}
    </nav>
  );
}

function NavGroup({
  section,
  activeHref,
  containsActive,
}: {
  section: AdminNavSection;
  activeHref: string | null;
  containsActive: boolean;
}) {
  const [open, setOpen] = useState(containsActive);
  // Bu gruptaki bir sayfaya gidildiğinde grup kapalıysa açılır; elle açılan
  // diğer gruplar açık kalır.
  useEffect(() => {
    if (containsActive) setOpen(true);
  }, [containsActive]);
  return (
    <details
      className={styles.navSection}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary
        className={
          containsActive ? `${styles.navHeading} ${styles.navHeadingCurrent}` : styles.navHeading
        }
      >
        <NavIcon group={section.label} className={styles.navIcon} />
        <span className={styles.navHeadingText}>{section.label}</span>
        {!open ? <span className={styles.navCount}>{section.items.length}</span> : null}
        <span className={styles.navChevron} aria-hidden="true" />
      </summary>
      <ul className={styles.navList}>
        {section.items.map((item) => (
          <li key={item.href}>
            <NavItemLink item={item} active={item.href === activeHref} />
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Etkin sayfanın adı (dar ekran üst çubuğu için). */
function activeLabel(sections: AdminNavSection[], pathname: string): string {
  const active = activeEntry(sections, pathname);
  if (!active) return "Yönetim";
  const { row, tab, child, href } = active;
  const name = child ?? (row.tabs.length > 1 ? tab.label : null);
  const label = name && name !== row.label ? `${row.label} · ${name}` : row.label;
  return pathname === href ? label : `${label} · ayrıntı`;
}

/**
 * Dar ekran (< 1024px) menüsü: üst çubuktaki düğme yan menüyü yerel modal
 * `<dialog>` içinde açar. Odak tuzağı, Esc ve odak dönüşü tarayıcıdan;
 * gezinme ve "Menüyü kapat" düğmesi de kapatır. Örtüye tıklama bilerek
 * kapatmaz (design.md "LoginModal" ile aynı kural). Açıkken sayfa kaydırması
 * kilitlenir.
 */
export function AdminMobileNav({
  sections,
  brand,
  roleLabel,
  siteHref,
}: {
  sections: AdminNavSection[];
  brand: string;
  roleLabel: string;
  /** Public sitenin kökü; ayrı yönetim ana makinesinde mutlak adres (karar 0056). */
  siteHref: string;
}) {
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const drawerId = useId();

  // Bir bağlantıya gidildiğinde çekmece kapanır.
  // biome-ignore lint/correctness/useExhaustiveDependencies: yalnızca adres değişimi tetikler.
  useEffect(() => {
    dialogRef.current?.close();
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = previous;
    };
  }, [open]);

  return (
    <>
      {/* Görünürlük sarmalayıcıda: Button kendi `display` kuralını taşır. */}
      <span className={styles.menuButton}>
        <Button
          type="button"
          variant="secondary"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={drawerId}
          onClick={() => {
            dialogRef.current?.showModal();
            setOpen(true);
          }}
        >
          Menü
        </Button>
      </span>
      <span className={styles.topbarTitle}>{activeLabel(sections, pathname)}</span>
      <dialog
        ref={dialogRef}
        id={drawerId}
        className={styles.drawer}
        aria-label="Yönetim menüsü"
        onClose={() => setOpen(false)}
      >
        <div className={styles.brand}>
          <span className={styles.brandLink}>
            {/* biome-ignore lint/performance/noImgElement: 32px uygulama ikonu (Next metadata rotası, 180px PNG); optimizasyon gerekmez. */}
            <img src="/apple-icon.png" alt="" className={styles.brandMark} width={32} height={32} />
            <span className={styles.brandTitle}>
              {brand}
              <span className={styles.brandSub}>{`Yönetim konsolu · ${roleLabel}`}</span>
            </span>
          </span>
          <Button
            type="button"
            variant="ghost"
            aria-label="Menüyü kapat"
            onClick={() => dialogRef.current?.close()}
          >
            <CloseIcon size={18} />
          </Button>
        </div>
        <div className={styles.sidebarScroll}>
          <AdminNavClient sections={sections} />
        </div>
        <div className={styles.sidebarFooter}>
          <a href={siteHref} className={styles.navLink}>
            Siteye dön
          </a>
        </div>
      </dialog>
    </>
  );
}

/**
 * Konum yolu: Yönetim / grup / satır (/ sekme) (/ Ayrıntı). Menüyle aynı (yetkiye göre süzülmüş)
 * listeden türetilir; adlandırılmış alt yol ("Yeni kampanya") kendi adıyla görünür. Genel bakışta
 * tek halka.
 */
export function AdminBreadcrumbs({ sections }: { sections: AdminNavSection[] }) {
  const pathname = usePathname();
  const active = activeEntry(sections, pathname);
  if (!active) return null;
  if (active.href === "/yonetim") {
    // Genel bakışta da üst çubuk boş kalmaz: tek halkalı konum.
    return (
      <nav aria-label="Konum" className={`${styles.breadcrumbs} ${styles.breadcrumbsInTopbar}`}>
        <ol className={styles.breadcrumbList}>
          <li>
            <span aria-current="page">Yönetim</span>
          </li>
        </ol>
      </nav>
    );
  }
  const { section, row, tab, href } = active;
  const trail: { label: string; href: string }[] = [{ label: row.label, href: row.href }];
  const tabName = row.tabs.length > 1 && tab.label !== row.label;
  if (tabName) trail.push({ label: tab.label, href: tab.href });
  for (const sub of tab.children ?? []) {
    // Ara halkalar da görünür: E-posta / Kampanyalar / Yeni kampanya.
    if (href === sub.href || href.startsWith(`${sub.href}/`)) trail.push(sub);
  }
  if (pathname !== href) trail.push({ label: "Ayrıntı", href: pathname });
  return (
    <nav aria-label="Konum" className={`${styles.breadcrumbs} ${styles.breadcrumbsInTopbar}`}>
      <ol className={styles.breadcrumbList}>
        <li>
          <Link href="/yonetim">Yönetim</Link>
        </li>
        <li>{section.label}</li>
        {trail.map((step, index) => (
          <li key={`${step.href}:${step.label}`}>
            {index === trail.length - 1 ? (
              <span aria-current="page">{step.label}</span>
            ) : step.href === COLLECTION_PAGE_PATH ? (
              // Belge yüklemesi ister (karar 0117).
              <a href={step.href}>{step.label}</a>
            ) : (
              <Link href={step.href}>{step.label}</Link>
            )}
          </li>
        ))}
      </ol>
      {pathname === tab.href && tab.description ? (
        <p className={styles.breadcrumbNote}>{tab.description}</p>
      ) : null}
    </nav>
  );
}
