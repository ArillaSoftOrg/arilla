"use client";

import { type ReactNode, useState } from "react";
import styles from "../../admin.module.css";

export interface SourceTab {
  id: string;
  label: string;
  panel: ReactNode;
}

/**
 * Kaynak sekmeleri (karar 0230). Sekme değiştirmek SAYFA GEZİNMESİ DEĞİLDİR: tüm kaynak panelleri
 * bağlı kalır (ortak zamanlayıcı her kaynağın yürütücüsüne erişir) ve belge yeniden yüklenmez
 * (toplama CSP'si geçerli kalır). Adres `?kaynak=` ile güncellenir; yenilemede aynı sekme açılır.
 */
export function SourceTabs({ tabs, initial }: { tabs: readonly SourceTab[]; initial: string }) {
  const [active, setActive] = useState(
    tabs.some((t) => t.id === initial) ? initial : (tabs[0]?.id ?? ""),
  );

  function select(id: string) {
    setActive(id);
    const url = new URL(window.location.href);
    url.searchParams.set("kaynak", id);
    url.searchParams.delete("sablon_ok");
    url.searchParams.delete("sablon_hata");
    url.hash = "";
    window.history.replaceState(window.history.state, "", url);
  }

  return (
    <div>
      <div className={styles.tabs} role="tablist" aria-label="Toplama kaynakları">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`kaynak-sekme-${t.id}`}
            aria-selected={t.id === active}
            aria-controls={`kaynak-panel-${t.id}`}
            className={[styles.tab, styles.tabButton, t.id === active ? styles.tabActive : ""]
              .filter(Boolean)
              .join(" ")}
            onClick={() => select(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`kaynak-panel-${t.id}`}
          aria-labelledby={`kaynak-sekme-${t.id}`}
          hidden={t.id !== active}
        >
          {t.panel}
        </div>
      ))}
    </div>
  );
}
