"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { resolveLegacyTrendAnchor } from "./trend-taxonomy.ts";
import { replaceHash } from "./trend-view-state.ts";
import styles from "./trendler-editorial.module.css";

export interface TrendTabItem {
  key: string;
  label: string;
  panel: ReactNode;
}

/** Panel ve sekme kimlikleri: `#trend-<anahtar>` capasi (eski bolum baglantilari) ilgili sekmeyi acar. */
export function trendPanelId(key: string): string {
  return `trend-${key}`;
}

function tabId(key: string): string {
  return `trend-sekme-${key}`;
}

/**
 * Konu sekmeleri (karar 0316): WAI-ARIA sekme deseni. Sekmeler sayfa ici gecistir (URL yok); tum
 * panellerin baglantilari sunucu ciktisindadir. Sunucu ilk sekmeyi secili cizer (hidrasyon uyumlu);
 * adreste `#trend-<anahtar>` varsa baglaninca o sekme secilir. Klavye: sol/sag ok, Home, End;
 * yalniz secili sekme Tab sirasindadir. Secili durum yalniz renkle degil kalin yazi + alt cizgiyle
 * ve `aria-selected` ile belirtilir. Eski bolum capalari (`#trend-moda`, `#trend-seasonal` ...)
 * yeni sekmeye ya da tema bolumune yonlenir; adres yeni capaya duzeltilir (geriye uyum).
 * `aside`: sekme satirinin sonundaki sabit baglanti ("Tüm koleksiyonlar"); sekme degildir.
 * Telefonda sekmeler tasarsa kenar solmasina ek olarak bir ok butonu cizilir (`tabHint`):
 * adli buton (aria-label), klavyeyle erisilebilir; tasma yoksa ya da masaustunde gorunmez.
 */
export function TrendTabs({
  label,
  tabs,
  aside,
}: {
  label: string;
  tabs: readonly TrendTabItem[];
  aside?: ReactNode;
}) {
  const [selected, setSelected] = useState(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const tablistId = useId();
  // Kaydirma ipucu: yalniz tasma OLAN yonde kenar solmasi (kisa listede ve uc konumda yok).
  const [fade, setFade] = useState<"none" | "start" | "end" | "both">("none");

  useEffect(() => {
    function applyHash() {
      const hash = window.location.hash.slice(1);
      if (!hash) return;
      const index = tabs.findIndex((tab) => trendPanelId(tab.key) === hash);
      if (index >= 0) {
        setSelected(index);
        return;
      }
      const legacy = resolveLegacyTrendAnchor(hash);
      if (!legacy) return;
      const legacyIndex =
        legacy.kind === "tab" ? tabs.findIndex((tab) => tab.key === legacy.key) : -1;
      // Hedef sekme yoksa (konu bos) ya da hedef bir tema bolumuyse ilgili kesite kaydirilir; bolum
      // de yoksa tum koleksiyonlara.
      const targetId =
        legacyIndex >= 0
          ? trendPanelId(tabs[legacyIndex]?.key ?? "")
          : legacy.kind === "section" && document.getElementById(legacy.id)
            ? legacy.id
            : "trend-all";
      if (legacyIndex >= 0) setSelected(legacyIndex);
      replaceHash(`#${targetId}`);
      requestAnimationFrame(() => document.getElementById(targetId)?.scrollIntoView());
    }
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, [tabs]);

  // Cok sekmede cubuk yatay kayar: secili sekme (tikla, ok tuslari, adres capasi) gorunur alanda kalir.
  // `inline: nearest` yalniz gerekirse kaydirir; sayfa dikey konumu degismez (`block: nearest`).
  useEffect(() => {
    tabRefs.current[selected]?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [selected]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: sekme listesi degisince tasma yeniden olculur.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const scroller = list.parentElement;
    function measure() {
      if (!list) return;
      // Tasma, listenin KENDI genisligine gore degil, kabin tam genisligine gore olculur: tasma
      // varken sagda ayrilan ok yeri listeyi daraltir; kendi genisligine bakmak sigan sekmelerde
      // bile "tasiyor" sonucu verip oku sonsuza dek gosterirdi.
      // Liste kabindan negatif kenar boslugu kadar tasabilir (masaustunde odak halkasi payi): bu pay
      // kullanilabilir genislige eklenir, yoksa sigan sekmeler 8 px'lik bir bolgede "tasiyor" sayilirdi.
      const style = getComputedStyle(list);
      const available =
        (scroller?.clientWidth ?? list.clientWidth) -
        (Number.parseFloat(style.marginInlineStart) || 0) -
        (Number.parseFloat(style.marginInlineEnd) || 0);
      if (list.scrollWidth <= available + 1) {
        setFade("none");
        return;
      }
      const max = list.scrollWidth - list.clientWidth;
      const start = list.scrollLeft > 1;
      const end = list.scrollLeft < max - 1;
      setFade(start && end ? "both" : start ? "start" : end ? "end" : "none");
    }
    measure();
    list.addEventListener("scroll", measure, { passive: true });
    // Kap, liste VE her sekme izlenir: yazi tipi yuklenince ya da etiket degisince sekme genisler,
    // liste kutusu ayni kalir (yalniz liste izlenseydi oklar bayat kalirdi).
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (scroller) observer?.observe(scroller);
    observer?.observe(list);
    for (const child of Array.from(list.children)) observer?.observe(child);
    if (document.fonts?.ready) void document.fonts.ready.then(measure);
    return () => {
      list.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, [tabs]);

  // Kaydirma oklari gercek, adli butonlardir (Tab ile odaklanir, Enter/Bosluk ile calisir); yalniz
  // gorunur olduklari yonde DOM'da erisilebilirdir (gizliyken display/visibility ile cikar). Ok
  // gorselini CSS cizer (erisilebilir agacta yok). Odaktaki ok kaydirmayla kaybolursa odak secili sekmeye gecer.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `fade` oklarin gorunurlugunu degistirir; odak buna gore yeniden degerlendirilir.
  useEffect(() => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active.dataset.dir &&
      listRef.current?.parentElement?.contains(active) &&
      !active.hasAttribute("data-show")
    ) {
      tabRefs.current[selected]?.focus({ preventScroll: true });
    }
  }, [fade, selected]);

  function scrollList(direction: 1 | -1) {
    const list = listRef.current;
    if (!list) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    list.scrollBy({
      left: direction * list.clientWidth * 0.7,
      behavior: reduce ? "auto" : "smooth",
    });
  }

  function select(index: number, focus: boolean) {
    setSelected(index);
    const tab = tabs[index];
    if (tab) replaceHash(`#${trendPanelId(tab.key)}`);
    if (focus) tabRefs.current[index]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = tabs.length - 1;
    const next =
      event.key === "ArrowRight"
        ? index === last
          ? 0
          : index + 1
        : event.key === "ArrowLeft"
          ? index === 0
            ? last
            : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    select(next, true);
  }

  return (
    <div className={styles.tabsRoot}>
      <div className={styles.tabBar}>
        <div className={styles.tabScroller} data-overflow={fade === "none" ? undefined : ""}>
          <div
            ref={listRef}
            id={tablistId}
            role="tablist"
            aria-label={label}
            className={styles.tabList}
            data-fade={fade}
          >
            {tabs.map((tab, index) => (
              <button
                key={tab.key}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                type="button"
                role="tab"
                id={tabId(tab.key)}
                aria-selected={index === selected}
                aria-controls={trendPanelId(tab.key)}
                tabIndex={index === selected ? 0 : -1}
                className={styles.tab}
                data-label={tab.label}
                onClick={() => select(index, false)}
                onKeyDown={(event) => onKeyDown(event, index)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="Önceki kategorilere kaydır"
            aria-controls={tablistId}
            className={styles.tabHint}
            data-dir="start"
            data-show={fade === "start" || fade === "both" ? "" : undefined}
            onClick={() => scrollList(-1)}
          />
          <button
            type="button"
            aria-label="Sonraki kategorilere kaydır"
            aria-controls={tablistId}
            className={styles.tabHint}
            data-dir="end"
            data-show={fade === "end" || fade === "both" ? "" : undefined}
            onClick={() => scrollList(1)}
          />
        </div>
        {aside}
      </div>
      {tabs.map((tab, index) => (
        <div
          key={tab.key}
          role="tabpanel"
          id={trendPanelId(tab.key)}
          aria-labelledby={tabId(tab.key)}
          hidden={index !== selected}
        >
          {tab.panel}
        </div>
      ))}
    </div>
  );
}
