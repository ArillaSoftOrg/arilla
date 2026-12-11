"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { formatTRY } from "./format.ts";
import {
  ChatBubbleIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CloseIcon,
  ImageIcon,
  SearchIcon,
} from "./icons.tsx";
import styles from "./LibraryMenu.module.css";
import {
  initialPager,
  type LibraryPager,
  pagerCursor,
  pagerLabel,
  pagerNext,
  pagerPrev,
} from "./library-pager.ts";
import { relativeTimeLabel } from "./relative-time.ts";

export interface LibraryMenuCopy {
  trigger: string;
  title: string;
  panelLabel: string;
  close: string;
  all: string;
  categoriesLabel: string;
  searchLabel: string;
  searchPlaceholder: string;
  loading: string;
  remove: string;
  clear: string;
  empty: string;
  emptyFiltered: string;
  consentOff: string;
  consentLink: string;
  error: string;
  retry: string;
  prevPage: string;
  nextPage: string;
  /** Sayfa gostergesinin erisilebilir adi (orn. "Sayfa"). */
  pageLabel: string;
  /** Sohbet gecmisi sekmesi (karar 0283); yalniz `historyEndpoint` verilirse kullanilir. */
  tabsLabel?: string;
  tabChats?: string;
  tabProducts?: string;
  chatSearchLabel?: string;
  chatSearchPlaceholder?: string;
  chatEmpty?: string;
  chatEmptyFiltered?: string;
}

export interface LibraryMenuProps {
  copy: LibraryMenuCopy;
  /** `GET` ucu (oturumdan okur); varsayilan `/api/kutuphane`. */
  endpoint?: string;
  /** Rizayi acma sayfasi (bos durumda baglanti). */
  consentHref: string;
  /** Server action'lar: kullanici yalniz kendi satirini siler. */
  onRemove: (productId: number) => Promise<void>;
  onClear: () => Promise<void>;
  /** `text`: yalniz "Kutuphane" yazisi (ikonsuz, cercevesiz); sohbet cubugu icin. */
  triggerStyle?: "default" | "text";
  /** Karar 0283: verilirse panelde "Sohbetler" sekmesi (oturum sahibinin sohbet gecmisi) acilir. */
  historyEndpoint?: string;
  /** Sohbet satirinin baglantisi (orn. `/?s=<id>`); kimlik sunucudan gelir. */
  historyHref?: (conversationId: string) => string;
}

interface LibraryRow {
  productId: number;
  slug: string;
  title: string;
  imageUrl: string | null;
  brand: string | null;
  minPrice: number | null;
}

interface ChatRow {
  id: string;
  title: string;
  at: string;
}

interface ChatResponse {
  nextCursor: string | null;
  items: ChatRow[];
}

type PanelView = "chats" | "products";

interface LibraryResponse {
  consent: boolean;
  categories: { slug: string; name: string }[];
  nextCursor: string | null;
  items: LibraryRow[];
}

type Status = "idle" | "loading" | "error";

const FOCUSABLE = "a[href], button:not(:disabled), input, [tabindex]:not([tabindex='-1'])";

/**
 * Karar 0217: Kutuphane - aramalarda ilk 3'te cikan gercek urunlerin kisisel vitrini.
 * Masaustunde baslik cubugundan acilan panel, telefonda alttan acilan sayfa (CSS).
 * Veri menu ACILINCA cekilir (baslik her sayfada sorgu yapmaz). Urun adi, gorsel ve fiyat
 * sunucuda guncel katalogdan gelir; bu bilesen hicbir sey saklamaz.
 */
export function LibraryMenu({
  copy,
  endpoint = "/api/kutuphane",
  consentHref,
  onRemove,
  onClear,
  triggerStyle = "default",
  historyEndpoint,
  historyHref = (id) => `/?s=${id}`,
}: LibraryMenuProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<PanelView>(historyEndpoint ? "chats" : "products");
  const [chats, setChats] = useState<ChatRow[]>([]);
  const [rows, setRows] = useState<LibraryRow[]>([]);
  const [categories, setCategories] = useState<{ slug: string; name: string }[]>([]);
  const [consent, setConsent] = useState(true);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [pager, setPager] = useState<LibraryPager>(initialPager);
  const [category, setCategory] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [broken, setBroken] = useState<ReadonlySet<number>>(new Set());
  const panelId = useId();
  const titleId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(
    async (cursor: string | null) => {
      const request = ++requestRef.current;
      setStatus("loading");
      try {
        const params = new URLSearchParams();
        const chatView = view === "chats" && historyEndpoint !== undefined;
        if (category && !chatView) params.set("kategori", category);
        if (debounced) params.set("q", debounced);
        if (cursor) params.set("cursor", cursor);
        const response = await fetch(
          `${chatView ? historyEndpoint : endpoint}?${params.toString()}`,
          {
            credentials: "same-origin",
            cache: "no-store",
          },
        );
        if (!response.ok) throw new Error("status");
        if (chatView) {
          const history = (await response.json()) as ChatResponse;
          if (request !== requestRef.current) return;
          setChats(history.items);
          setNextCursor(history.nextCursor);
          setStatus("idle");
          return;
        }
        const data = (await response.json()) as LibraryResponse;
        if (request !== requestRef.current) return;
        setRows(data.items);
        setCategories(data.categories);
        setConsent(data.consent);
        setNextCursor(data.nextCursor);
        setStatus("idle");
      } catch {
        if (request === requestRef.current) setStatus("error");
      }
    },
    [category, debounced, endpoint, historyEndpoint, view],
  );

  useEffect(() => {
    if (!open) return;
    setPager(initialPager());
    void load(null);
  }, [open, load]);

  function goTo(next: LibraryPager | null) {
    if (!next) return;
    setPager(next);
    void load(pagerCursor(next));
  }

  // Odak: acilinca panele, kapaninca tetige; Escape, dis tiklama, Tab dongusu.
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus({ preventScroll: true });
    const previousOverflow = document.body.style.overflow;
    const mobile = window.matchMedia("(max-width: 639.98px)");
    if (mobile.matches) document.body.style.overflow = "hidden";

    function close() {
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.getClientRects().length > 0,
      );
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  async function remove(productId: number) {
    setRows((previous) => previous.filter((row) => row.productId !== productId));
    try {
      await onRemove(productId);
    } finally {
      setPager(initialPager());
      void load(null);
    }
  }

  async function clearAll() {
    setRows([]);
    setCategories([]);
    setNextCursor(null);
    try {
      await onClear();
    } finally {
      setPager(initialPager());
      void load(null);
    }
  }

  const chatView = view === "chats" && historyEndpoint !== undefined;
  const filtered = (!chatView && category !== null) || debounced !== "";
  const empty = status === "idle" && (chatView ? chats.length === 0 : rows.length === 0);

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={
          triggerStyle === "text" ? `${styles.trigger} ${styles.triggerText}` : styles.trigger
        }
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        onClick={() => setOpen((value) => !value)}
      >
        {triggerStyle === "text" ? (
          <ImageIcon size={20} className={styles.triggerIcon} />
        ) : (
          <ImageIcon size={18} />
        )}
        <span className={styles.triggerLabel}>{copy.trigger}</span>
        {triggerStyle === "text" ? (
          open ? (
            <ChevronUpIcon size={16} />
          ) : (
            <ChevronDownIcon size={16} />
          )
        ) : null}
      </button>

      {open ? (
        <>
          <div className={styles.scrim} aria-hidden="true" onClick={() => setOpen(false)} />
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className={styles.panel}
          >
            <div className={styles.head}>
              <h2 id={titleId} className={`${styles.title} ${styles.srOnly}`}>
                {copy.title}
              </h2>
              {!chatView && rows.length > 0 && !filtered ? (
                <button type="button" className={styles.textButton} onClick={clearAll}>
                  {copy.clear}
                </button>
              ) : null}
              <button
                type="button"
                className={styles.iconButton}
                aria-label={copy.close}
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus({ preventScroll: true });
                }}
              >
                <CloseIcon size={20} />
              </button>
            </div>

            {historyEndpoint ? (
              <fieldset className={styles.tabs} aria-label={copy.tabsLabel ?? copy.title}>
                {(["chats", "products"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={styles.tab}
                    aria-pressed={view === key}
                    onClick={() => {
                      if (view === key) return;
                      setView(key);
                      setQuery("");
                      setDebounced("");
                      setPager(initialPager());
                      setNextCursor(null);
                    }}
                  >
                    {key === "chats" ? copy.tabChats : copy.tabProducts}
                  </button>
                ))}
              </fieldset>
            ) : null}

            {!chatView && categories.length > 0 ? (
              <fieldset className={styles.chips} aria-label={copy.categoriesLabel}>
                <button
                  type="button"
                  className={styles.chip}
                  aria-pressed={category === null}
                  onClick={() => setCategory(null)}
                >
                  {copy.all}
                </button>
                {categories.map((item) => (
                  <button
                    key={item.slug}
                    type="button"
                    className={styles.chip}
                    aria-pressed={category === item.slug}
                    onClick={() => setCategory(item.slug)}
                  >
                    {item.name}
                  </button>
                ))}
              </fieldset>
            ) : null}

            <div className={styles.body} aria-busy={status === "loading"}>
              {chatView && chats.length > 0 ? (
                // biome-ignore lint/a11y/noRedundantRoles: `list-style: none` Safari/VoiceOver'da liste rolunu dusurur.
                <ul role="list" className={styles.list}>
                  {chats.map((chat) => (
                    <li key={chat.id} className={styles.item}>
                      <a href={historyHref(chat.id)} className={styles.link}>
                        <span className={styles.thumb}>
                          <ChatBubbleIcon size={20} className={styles.placeholder} />
                        </span>
                        <span className={styles.copy}>
                          <span className={styles.name}>{chat.title}</span>
                          <span className={styles.meta}>{relativeTimeLabel(chat.at)}</span>
                        </span>
                        <ChevronRightIcon size={16} className={styles.chevron} />
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}

              {!chatView && rows.length > 0 ? (
                // biome-ignore lint/a11y/noRedundantRoles: `list-style: none` Safari/VoiceOver'da liste rolunu dusurur.
                <ul role="list" className={styles.list}>
                  {rows.map((row) => (
                    <li key={row.productId} className={styles.item}>
                      <a href={`/urun/${row.slug}`} className={styles.link}>
                        <span className={styles.thumb}>
                          {row.imageUrl && !broken.has(row.productId) ? (
                            <img
                              src={row.imageUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onError={() => setBroken((prev) => new Set(prev).add(row.productId))}
                            />
                          ) : (
                            <ImageIcon size={20} className={styles.placeholder} />
                          )}
                        </span>
                        <span className={styles.copy}>
                          <span className={styles.name}>{row.title}</span>
                          <span className={styles.meta}>
                            {[row.brand, row.minPrice !== null ? formatTRY(row.minPrice) : null]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                        <ChevronRightIcon size={16} className={styles.chevron} />
                      </a>
                      <button
                        type="button"
                        className={styles.removeButton}
                        aria-label={`${copy.remove}: ${row.title}`}
                        onClick={() => remove(row.productId)}
                      >
                        <CloseIcon size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}

              {status === "loading" && (chatView ? chats.length === 0 : rows.length === 0) ? (
                <p className={styles.note} role="status">
                  {copy.loading}
                </p>
              ) : null}
              {status === "error" ? (
                <p className={styles.note} role="alert">
                  {copy.error}{" "}
                  <button type="button" className={styles.textButton} onClick={() => load(null)}>
                    {copy.retry}
                  </button>
                </p>
              ) : null}
              {empty && chatView ? (
                <p className={styles.note}>{filtered ? copy.chatEmptyFiltered : copy.chatEmpty}</p>
              ) : null}
              {empty && !chatView ? (
                <p className={styles.note}>
                  {filtered ? copy.emptyFiltered : consent ? copy.empty : copy.consentOff}{" "}
                  {!filtered && !consent ? (
                    <a href={consentHref} className={styles.noteLink}>
                      {copy.consentLink}
                    </a>
                  ) : null}
                </p>
              ) : null}
            </div>

            <div className={styles.foot}>
              <label className={styles.search}>
                <SearchIcon size={18} />
                <span className={styles.srOnly}>
                  {chatView ? (copy.chatSearchLabel ?? copy.searchLabel) : copy.searchLabel}
                </span>
                <input
                  type="search"
                  value={query}
                  maxLength={80}
                  placeholder={
                    chatView
                      ? (copy.chatSearchPlaceholder ?? copy.searchPlaceholder)
                      : copy.searchPlaceholder
                  }
                  autoComplete="off"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              {pager.cursors.length > 1 || nextCursor ? (
                <nav className={styles.pager} aria-label={copy.pageLabel}>
                  <button
                    type="button"
                    className={styles.pagerButton}
                    aria-label={copy.prevPage}
                    disabled={pager.cursors.length <= 1 || status === "loading"}
                    onClick={() => goTo(pagerPrev(pager))}
                  >
                    <ChevronLeftIcon size={18} />
                  </button>
                  <span className={styles.pagerLabel} aria-live="polite">
                    {pagerLabel(pager, nextCursor !== null)}
                  </span>
                  <button
                    type="button"
                    className={styles.pagerButton}
                    aria-label={copy.nextPage}
                    disabled={nextCursor === null || status === "loading"}
                    onClick={() => goTo(pagerNext(pager, nextCursor))}
                  >
                    <ChevronRightIcon size={18} />
                  </button>
                </nav>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
