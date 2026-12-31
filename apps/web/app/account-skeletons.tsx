import { ProductCardSkeleton, VisuallyHidden } from "@arilla/ui";
import list from "./account-list-page.module.css";
import own from "./account-skeletons.module.css";
import saved from "./kaydettiklerim/page.module.css";
import { SAVED_COPY } from "./kaydettiklerim/saved-copy.ts";
import masonry from "./lib/masonry/masonry-grid.module.css";

/**
 * Kütüphane sayfalarının `<Suspense>` yedekleri (karar 0393). Rota `loading.tsx`'i DEĞİL: oturum
 * denetimi (yönlendirme) sayfada, akıştan önce kalır (karar 0083).
 */
const SLOTS = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
const LOADING = "Yükleniyor";

export function SavedSkeleton() {
  return (
    <div className={`${saved.page} ${own.loading}`} aria-busy="true">
      <header className={saved.header}>
        <h1 className={saved.title}>{SAVED_COPY.title}</h1>
        <VisuallyHidden>{LOADING}</VisuallyHidden>
      </header>
      <ul className={saved.grid} aria-hidden="true">
        {SLOTS.map((slot) => (
          <li key={slot} className={saved.item}>
            <div className={saved.cardSlot}>
              <ProductCardSkeleton />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HistorySkeleton() {
  return (
    <div className={`${list.page} ${own.loading}`} aria-busy="true">
      <div className={list.header}>
        <h1 className={list.title}>Geçmişim</h1>
        <VisuallyHidden>{LOADING}</VisuallyHidden>
      </div>
      <ul className={`${masonry.grid} ${masonry.fluid}`} aria-hidden="true">
        {SLOTS.map((slot) => (
          <li key={slot}>
            <div className={own.card}>
              <div className={own.cardMedia} />
              <div className={own.cardInfo}>
                <div className={`${own.block} ${own.line}`} />
                <div className={`${own.block} ${own.line} ${own.short}`} />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AlertsSkeleton() {
  return (
    <div className={`${list.page} ${own.loading}`} aria-busy="true">
      <h1 className={list.title}>Alarmlarım</h1>
      <VisuallyHidden>{LOADING}</VisuallyHidden>
      <ul className={list.alertList} aria-hidden="true">
        {SLOTS.slice(0, 4).map((slot) => (
          <li key={slot} className={list.alertRow}>
            <span className={list.alertThumb}>
              <span className={`${own.block} ${own.thumb}`} />
            </span>
            <div className={list.alertBody}>
              <div className={`${own.block} ${own.line}`} />
              <div className={`${own.block} ${own.line} ${own.short}`} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
