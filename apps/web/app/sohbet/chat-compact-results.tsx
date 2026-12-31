"use client";

import { ProductImage } from "@arilla/ui";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  type CompactPhase,
  compactTileCount,
  HOLD_RELEASE_IDLE_MS,
  overlaysFor,
  phaseOnCompactChange,
  shouldReleaseHold,
} from "./chat-compact-results.ts";
import { CHAT_COPY } from "./chat-copy.ts";
import styles from "./sohbet.module.css";

export interface CompactTile {
  id: number;
  imageUrl: string | null;
}

/** Görünümün üstüne yakın, okunan öğeyi yakalayan yoklama noktası (üst çubuğun altında). */
function probePoint(): { x: number; y: number } {
  return { x: window.innerWidth / 2, y: Math.min(160, window.innerHeight / 3) };
}

/**
 * Blok kompakta dönerken okunan yeri korumak için: görünümdeki öğenin konumunu kaydeder ve tarayıcı
 * kaydırma çıpasını bu değişim için kapatır. Çıpa tarayıcıya bağlıdır: Chrome telafi eder, WebKit'te
 * aynı durumda belge kısalınca yalnız en alta sıkıştırır (ölçüldü); bu yüzden telafi açıkça yapılır.
 * Kayıt `blockEl`'in DIŞINDA bir öğeye alınır (blok görünümde değil, kendi kısalması ölçü olmasın).
 */
function captureReadingAnchor(blockEl: Element | null): { el: Element; top: number } | null {
  const { x, y } = probePoint();
  const el = document.elementFromPoint(x, y);
  if (!el || el === document.documentElement || el === document.body) return null;
  if (blockEl?.contains(el)) return null;
  document.documentElement.style.overflowAnchor = "none";
  return { el, top: el.getBoundingClientRect().top };
}

/** Kısalma sonrası öğe yerinden oynadıysa (yalnız yukarıdaki blok küçüldüğünde) kaydırmayı düzeltir. */
function restoreReadingAnchor(anchor: { el: Element; top: number }): void {
  try {
    if (anchor.el.isConnected) {
      const delta = anchor.el.getBoundingClientRect().top - anchor.top;
      if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "auto" });
    }
  } finally {
    document.documentElement.style.removeProperty("overflow-anchor");
  }
}

/**
 * Önceki yanıtların ürün ızgarası (karar 0291): varsayılan kompakt önizleme, tıklayınca aynı tam
 * ızgara (`children`, sunucuda zaten çizilmiş; yeni katalog/model çağrısı yok). Sütun sayısı ve "+N"
 * kaplaması CSS container query ile seçilir: ölçüm, titreme ve yerleşim kayması yok. Açık durum
 * bileşende tutulur; yeniden çizimlerde sıfırlanmaz.
 *
 * Karar 0383 (issue #746): yeni mesaj gönderilince (`compact` oturum içinde false -> true) blok
 * kullanıcının görünümündeyse tam ızgara AYNI düğümlerle tutulur (yeniden bağlanma, görsel yükleme ya da
 * ağ isteği yok) ve görünümden ayrılıp kaydırma durulunca kompakta döner; böylece okunan yer kısalıp
 * kaydırma konumu 0'a sıkışmaz. Sayfa açılırken zaten kompakt olan bloklar hemen kompakt çizilir.
 */
export function ChatCompactResults({
  tiles,
  total,
  aliexpress,
  compact,
  children,
}: {
  tiles: readonly CompactTile[];
  total: number;
  aliexpress: boolean;
  /** Sunucudan gelen karar (0291): kendisinden sonra yeni kullanıcı mesajı var. */
  compact: boolean;
  children: ReactNode;
}) {
  const [phase, setPhase] = useState<CompactPhase>(compact ? "compact" : "full");
  const seenCompact = useRef(compact);
  const blockRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<{ el: Element; top: number } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const regionId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const touched = useRef(false);

  // `compact` oturum içinde değişti: görünümdeki blok tutulur. Tam ızgara bu çizimde hâlâ DOM'dadır
  // (karar verilene kadar `phase` değişmedi); ölçüm ve geçiş boyamadan ÖNCE olur, titreme yok.
  useLayoutEffect(() => {
    if (seenCompact.current === compact) return;
    seenCompact.current = compact;
    const block = blockRef.current?.firstElementChild ?? null;
    const rect = block?.getBoundingClientRect();
    const next = phaseOnCompactChange({
      compact,
      inView: rect ? rect.bottom > 0 && rect.top < window.innerHeight : false,
      focusWithin: block?.contains(document.activeElement) ?? false,
    });
    if (next === "compact") anchorRef.current = captureReadingAnchor(block);
    setPhase(next);
  }, [compact]);

  // Bileşen kapanırsa çıpa kapatması açık kalmasın.
  useEffect(
    () => () => {
      if (anchorRef.current) document.documentElement.style.removeProperty("overflow-anchor");
    },
    [],
  );

  // Kompakta geçiş boyanmadan önce okunan öğe yerine alınır (blok kısalırken konum oynamaz).
  useLayoutEffect(() => {
    if (phase !== "compact" || !anchorRef.current) return;
    const anchor = anchorRef.current;
    anchorRef.current = null;
    restoreReadingAnchor(anchor);
  }, [phase]);

  // Tutulan blok görünümden çıkıp kaydırma durulunca (momentum bitince) kompakta döner. Görünümde ya da
  // odak içindeyken bırakılmaz. Gözlemci yalnız tutulan blok için vardır.
  useEffect(() => {
    if (phase !== "hold") return;
    const block = blockRef.current?.firstElementChild;
    if (!block) return;
    let inView = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const focusWithin = () => block.contains(document.activeElement);
    const release = () => {
      timer = undefined;
      if (!shouldReleaseHold({ inView, focusWithin: focusWithin() })) return;
      anchorRef.current = captureReadingAnchor(block);
      setPhase("compact");
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(release, HOLD_RELEASE_IDLE_MS);
    };
    const observer = new IntersectionObserver((entries) => {
      inView = entries.at(-1)?.isIntersecting ?? inView;
      if (inView) clearTimeout(timer);
      else schedule();
    });
    observer.observe(block);
    // Kaydırma sürerken bekle: kullanıcının parmağı/momentumu ile yarışılmaz.
    const onScroll = () => {
      if (timer !== undefined) schedule();
    };
    const onFocusOut = () => {
      if (!inView) schedule();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    block.addEventListener("focusout", onFocusOut);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      block.removeEventListener("focusout", onFocusOut);
    };
  }, [phase]);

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

  // Tam ızgara (en son blok) ya da tutulan blok: ızgara AYNI düğüm olarak kalır; sarmalayıcı yerleşimi
  // etkilemez (`display: contents`) ve yalnız ölçüm için vardır.
  if (phase !== "compact") {
    return (
      <div ref={blockRef} className={styles.compactHold}>
        {children}
      </div>
    );
  }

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
