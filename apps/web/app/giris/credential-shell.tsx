import { Badge } from "@arilla/ui";
import type { ReactNode } from "react";
import { HOME_COPY } from "../home-copy.ts";
import { SITE_BRAND } from "../site-config.ts";
import { CREDENTIAL_COPY as COPY } from "./credential-copy.ts";
import styles from "./page.module.css";

/** Giris ve kayit akislarinda ortak marka ve surum etiketi. */
export function AuthBrand() {
  return (
    <a
      className={styles.brand}
      href="/"
      aria-label={`${SITE_BRAND} ${HOME_COPY.betaLabel} ana sayfa`}
    >
      <span>{SITE_BRAND}</span>
      <Badge tone="brand">{HOME_COPY.betaLabel}</Badge>
    </a>
  );
}

/**
 * E-posta + şifre ekranlarının ortak çerçevesi (`/giris/telefon` ile aynı
 * düzen): marka, kapat, başlık, bildirim ve alt bağlantılar.
 */
export function CredentialShell({
  titleId,
  title,
  notice,
  noticeRole = "alert",
  closeHref = "/giris",
  backHref = "/giris",
  children,
  footer,
}: {
  titleId: string;
  title: string;
  notice?: string;
  noticeRole?: "alert" | "status";
  closeHref?: string;
  /** "Diğer giriş seçenekleri" hedefi (kayıt niyetini ve `next`'i taşıyabilir). */
  backHref?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <AuthBrand />
      <a className={styles.close} href={closeHref} aria-label={`${title} ekranını kapat`}>
        ×
      </a>
      <main id="icerik" tabIndex={-1} className={styles.panel} aria-labelledby={titleId}>
        <h1 id={titleId} className={styles.title}>
          {title}
        </h1>
        {notice ? (
          <p role={noticeRole} className={styles.notice}>
            {notice}
          </p>
        ) : null}
        {children}
        <div className={styles.linkRow}>
          {footer}
          <a className={styles.legal} href={backHref}>
            {COPY.back}
          </a>
        </div>
      </main>
    </div>
  );
}

/** `/giris` ile aynı yasal not (Kullanım Koşulları + Gizlilik); giriş modalı ve hesap açılan ekranlarda gösterilir. */
export function LegalNote() {
  return (
    <p className={styles.legal}>
      Devam ederek, {SITE_BRAND}'nin <a href="/kosullar">Kullanım Koşulları'nı</a> kabul etmiş ve{" "}
      <a href="/gizlilik">Gizlilik Politikamızı</a> okuduğunuzu onaylamış olursunuz. ManiCepte 13
      yaş ve üzeri içindir. 13–17 yaşındaysanız hizmeti veli veya vasinizin izniyle
      kullanabilirsiniz. ManiPuan 18 yaş ve üzeri içindir.
    </p>
  );
}

/** `next` değerini bağlantılara taşır (yalnızca güvenli yol; sunucu yine süzer). */
export function withNext(href: string, next: string): string {
  if (!next || next === "/") return href;
  return `${href}${href.includes("?") ? "&" : "?"}next=${encodeURIComponent(next)}`;
}
