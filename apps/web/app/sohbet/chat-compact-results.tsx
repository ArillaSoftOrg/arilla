"use client";

import { ProductImage } from "@arilla/ui";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { compactTileCount, overlaysFor } from "./chat-compact-results.ts";
import { CHAT_COPY } from "./chat-copy.ts";
import styles from "./sohbet.module.css";

export interface CompactTile {
  id: number;
  imageUrl: string | null;
}

/**
 * Önceki yanıtların ürün ızgarası (karar 0291): varsayılan kompakt önizleme, tıklayınca aynı tam
 * ızgara (`children`, sunucuda zaten çizilmiş; yeni katalog/model çağrısı yok). Sütun sayısı ve "+N"
 * kaplaması CSS container query ile seçilir: ölçüm, titreme ve yerleşim kayması yok. Açık durum
 * bileşende tutulur; yeniden çizimlerde sıfırlanmaz.
 */
export function ChatCompactResults({
  tiles,
  total,
  aliexpress,
  children,
}: {
  tiles: readonly CompactTile[];
  total: number;
  aliexpress: boolean;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const regionId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const touched = useRef(false);

  // Durum değişince odak, yerine geçen denetime gider (düğme DOM'dan kalkar).
  useEffect(() => {
    if (!touched.current) return;
    if (expanded) toggleRef.current?.focus({ preventScroll: true });
    else {
      const trigger = rootRef.current?.querySelector<HTMLElement>("[data-compact-trigger]");
      trigger?.focus({ preventScroll: true });
      // Küçülünce blok görünür kalsın (sayfa kontrolsüz sıçramasın).
      rootRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [expanded]);

  const toggle = (next: boolean) => {
    touched.current = true;
    setExpanded(next);
  };

  if (expanded) {
    return (
      <div ref={rootRef} id={regionId} className={styles.compactOpen}>
        {children}
        <button
          ref={toggleRef}
          type="button"
          className={styles.compactCollapse}
          aria-expanded={true}
          aria-controls={regionId}
          onClick={() => toggle(false)}
        >
          {CHAT_COPY.compactCollapse}
        </button>
      </div>
    );
  }

  const shown = tiles.slice(0, compactTileCount(total));
  return (
    <div ref={rootRef} className={styles.compact}>
      <button
        type="button"
        data-compact-trigger=""
        className={styles.compactGrid}
        aria-expanded={false}
        aria-label={CHAT_COPY.compactExpandLabel(total)}
        onClick={() => toggle(true)}
      >
        {shown.map((tile, index) => (
          <span
            key={tile.id}
            className={styles.compactTile}
            data-cell={index}
            data-cap8={index >= 8 ? "" : undefined}
            data-cap12={index >= 12 ? "" : undefined}
          >
            {tile.imageUrl ? (
              <ProductImage
                src={tile.imageUrl}
                alt=""
                fit="contain"
                aspectRatio={1}
                loading="lazy"
                sizes="(min-width: 800px) 111px, 25vw"
                referrerPolicy="no-referrer"
                aliexpress={aliexpress}
                className={styles.compactImage}
              />
            ) : null}
            {overlaysFor(index, total).map((overlay) => (
              <span
                key={overlay.capacity}
                className={styles.compactMore}
                data-capacity={overlay.capacity}
                aria-hidden="true"
              >
                +{overlay.hidden.toLocaleString("tr-TR")}
              </span>
            ))}
          </span>
        ))}
      </button>
      <button
        type="button"
        className={styles.compactCaption}
        aria-expanded={false}
        onClick={() => toggle(true)}
      >
        {CHAT_COPY.compactCaption(total)}
      </button>
    </div>
  );
}
