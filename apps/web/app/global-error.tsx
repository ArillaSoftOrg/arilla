"use client";

import "./globals.css";
import { classifyError, describeError } from "@arilla/core/errors";
import { useEffect } from "react";
import { BareHeader } from "./bare-header.tsx";
import actions from "./public-actions.module.css";
import styles from "./system-state.module.css";

/** Metinler docs/copy.md `error.*` - anahtarlar yorumda. */
const GLOBAL_ERROR_COPY = {
  documentTitle: "Bir hata oluştu – ManiCepte", // error.document_title
  title: "ManiCepte şu an açılamadı.", // error.global_title
  body: "Bir şeyler ters gitti. Tekrar dener misin?", // error.generic
  retry: "Tekrar dene", // action.retry
  homeAction: "Ana sayfaya dön", // error.home_action
} as const;

/**
 * Kok layout'un kendisi hata verdiginde devreye girer ve onun yerine gecer:
 * kendi `<html lang="tr">` / `<body>`'sini cizer (Next 16 error.md "Global
 * Error"). Kok layout'un stilleri gelmedigi icin `globals.css` (belirtecler +
 * depodaki font) burada ayrica import edilir. Tema cerezi okunmaz; tema
 * cihaz tercihinden (`prefers-color-scheme`) gelir. `metadata` desteklenmez,
 * baslik React `<title>` ile verilir. Bilincli olarak minimal: kabuk,
 * oturum ve veritabani bagimliligi yok; `@arilla/ui` de yuklenmez.
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const info = describeError({
    code: classifyError(error, { client: true }),
    reference: error.digest,
  });
  const known = info.code !== "unknown";
  const reloads = info.action === "reload";

  return (
    <html lang="tr">
      <body>
        <title>{GLOBAL_ERROR_COPY.documentTitle}</title>
        <div className={styles.bareShell}>
          <BareHeader />
          <main className={styles.gutter}>
            <div className={styles.page}>
              <div className={styles.text}>
                <h1 className={styles.title}>{known ? info.title : GLOBAL_ERROR_COPY.title}</h1>
                <p className={styles.body}>{known ? info.message : GLOBAL_ERROR_COPY.body}</p>
                {info.reference ? (
                  <p className={styles.body}>Referans kodu: {info.reference}</p>
                ) : null}
              </div>
              <div className={actions.actions}>
                <button
                  type="button"
                  className={actions.primary}
                  onClick={() => (reloads ? window.location.reload() : retry())}
                >
                  {reloads ? "Sayfayı yenile" : GLOBAL_ERROR_COPY.retry}
                </button>
                <a href="/" className={actions.secondary}>
                  {GLOBAL_ERROR_COPY.homeAction}
                </a>
              </div>
            </div>
          </main>
        </div>
      </body>
    </html>
  );
}
