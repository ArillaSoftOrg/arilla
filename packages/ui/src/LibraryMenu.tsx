"use client";

import {
  type ReactNode,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  type DeleteChatAction,
  type DeleteChatCopy,
  DeleteChatDialog,
} from "./DeleteChatDialog.tsx";
import {
  ChatBubbleIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  ImageIcon,
  SearchIcon,
  TrashIcon,
} from "./icons.tsx";
import styles from "./LibraryMenu.module.css";
import { relativeTimeLabel } from "./relative-time.ts";

export const LIBRARY_CATEGORY_KEYS = [
  "all",
  "moda",
  "elektronik",
  "mobilya",
  "parfum",
  "ev-yasam",
  "diger",
] as const;
export type LibraryCategoryKey = (typeof LIBRARY_CATEGORY_KEYS)[number];

export interface LibraryMenuCopy {
  trigger: string;
  title: string;
  /** Kategori şeridinin erişilebilir adı. */
  categoriesLabel: string;
  /** Şeritteki etiketler; `all` = Tümü. */
  categories: Record<LibraryCategoryKey, string>;
  searchOpen: string;
  searchLabel: string;
  searchPlaceholder: string;
  loading: string;
  empty: string;
  emptyFiltered: string;
  error: string;
  retry: string;
  prevPage: string;
  nextPage: string;
  /** Sayfa gostergesinin erisilebilir adi (orn. "Sayfa"). */
  pageLabel: string;
}

export interface LibraryMenuProps {
  copy: LibraryMenuCopy;
  /** `GET` ucu (oturumdan okur); sohbet geçmişi. */
  endpoint?: string;
  /** `text`: yalniz "Kutuphane" yazisi (ikonsuz, cercevesiz); sohbet cubugu icin. */
  triggerStyle?: "default" | "text";
  /** Sohbet satırının bağlantısı (örn. `/?s=<id>`); kimlik sunucudan gelir. */
  historyHref?: (conversationId: string) => string;
  /** Verilirse her satırda silme düğmesi çizilir (karar 0367). */
  deletion?: { copy: DeleteChatCopy; action: DeleteChatAction };
  /** Kök ve tetik için sayfaya özgü görünüm (karar 0378: `/hesap` kısayolu). Panel aynıdır. */
  className?: string;
  triggerClassName?: string;
  triggerContent?: ReactNode;
}

interface ChatRow {
  id: string;
  title: string;
  at: string;
  imageUrl: string | null;
}

interface ChatResponse {
  page: number;
  pageCount: number;
  total: number;
  /** Geçmişte sohbeti olan kategoriler (süzgeçten bağımsız, sabit sıra). */
  categories: LibraryCategoryKey[];
  items: ChatRow[];
}

type Status = "idle" | "loading" | "error";

const FOCUSABLE = "a[href], button:not(:disabled), input, [tabindex]:not([tabindex='-1'])";

/**
 * Karar 0284/0285: Kütüphane = oturum sahibinin araştırma (sohbet) geçmişi. Tek görünüm:
 * üstte kategori şeridi, ortada kaydırılabilir liste, altta arama + sayfalama. Üç bölüm bağımsız
 * grid satırıdır; yalnız liste kayar. Masaüstünde başlık çubuğundan açılan panel, telefonda kart (CSS).
 * Veri menü AÇILINCA çekilir; bu bileşen hiçbir şey saklamaz.
 */
export function LibraryMenu({
  copy,
  endpoint = "/api/sohbetler",
  triggerStyle = "default",
  historyHref = (id) => `/?s=${id}`,
  deletion,
  className,
  triggerClassName,
  triggerContent,
}: LibraryMenuProps) {
  const [open, setOpen] = useState(false);
  const [chats, setChats] = useState<ChatRow[]>([]);
  const [category, setCategory] = useState<LibraryCategoryKey>("all");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [available, setAvailable] = useState<readonly LibraryCategoryKey[]>([]);
  const [fade, setFade] = useState({ start: false, end: false });
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const [deleting, setDeleting] = useState<ChatRow | null>(null);
  const deletingRef = useRef(false);
  deletingRef.current = deleting !== null;
  const panelId = useId();
  const titleId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const catsRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);
  const tipFlipRef = useRef(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Süzgeç değişince ilk sayfaya dön.
  // biome-ignore lint/correctness/useExhaustiveDependencies: yalnız süzgeç değişimi tetikler.
  useEffect(() => {
    setPage(1);
  }, [category, debounced]);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setStatus("loading");
    try {
      const params = new URLSearchParams();
      if (category !== "all") params.set("kategori", category);
      if (debounced) params.set("q", debounced);
      if (page > 1) params.set("sayfa", String(page));
      const response = await fetch(`${endpoint}?${params.toString()}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) throw new Error("status");
      const data = (await response.json()) as ChatResponse;
      if (request !== requestRef.current) return;
      setChats(data.items);
      // Şerit yalnız tam geçmişten gelen listeyle güncellenir (arama/sayfalama onu değiştirmez).
      setAvailable(data.categories.filter((key) => key !== "all"));
      setPageCount(data.pageCount);
      if (data.page !== page) setPage(data.page);
      setStatus("idle");
      bodyRef.current?.scrollTo({ top: 0 });
    } catch {
      if (request === requestRef.current) setStatus("error");
    }
  }, [category, debounced, endpoint, page]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  // Odak: açılınca panele, kapanınca tetiğe; Escape, dış tıklama, Tab döngüsü.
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
      // Silme onayı açıkken Escape ve Tab diyaloğundur; panel kapanmaz.
      // `defaultPrevented`: pencere bu Escape ile kapandıysa `deleting` çoktan boşalmış olabilir.
      if (deletingRef.current || event.defaultPrevented) return;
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

  useEffect(() => {
    if (!open) setTip(null);
  }, [open]);

  useEffect(() => {
    if (searching) searchRef.current?.focus();
  }, [searching]);

  const shown: readonly LibraryCategoryKey[] = ["all", ...available];

  // Seçili kategori artık yoksa (örn. sohbet silindi) Tümü'ne dön.
  useEffect(() => {
    if (status === "idle" && category !== "all" && !available.includes(category)) {
      setCategory("all");
    }
  }, [status, category, available]);

  // Seçili kategoriyi görünür alana kaydır (yalnız şerit; sayfa kaymaz) ve kenar gradyanlarını güncelle.
  const updateFade = useCallback(() => {
    const el = catsRef.current;
    if (!el) return;
    const start = el.scrollLeft > 1;
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setFade((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: şerit içeriği/seçim değişince çalışır.
  useEffect(() => {
    const el = catsRef.current;
    if (!open || !el) return;
    const active = el.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (active) {
      const target = active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2;
      el.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
    }
    updateFade();
    const observer = new ResizeObserver(updateFade);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, category, available, updateFade]);

  // Tasarımla uyumlu ipucu: yalnız KESİLMİŞ başlıkta (tarayıcı title'ı yok); başlık zaten DOM'da.
  function showTip(event: SyntheticEvent<HTMLElement>, text: string) {
    const link = event.currentTarget;
    const name = link.querySelector<HTMLElement>("[data-name]");
    const panel = panelRef.current;
    if (!name || !panel || name.scrollWidth <= name.clientWidth + 1) return;
    const row = link.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const below = row.bottom - box.top + 4;
    const flip = row.bottom + 80 > box.bottom;
    setTip({
      text,
      top: flip ? row.top - box.top - 4 : below,
      left: Math.max(8, row.left - box.left + 8),
    });
    tipFlipRef.current = flip;
  }
  const hideTip = useCallback(() => setTip(null), []);

  /** Silinen ya da artık olmayan sohbet: açık ekransa ana sayfaya dön, değilse listeyi tazele. */
  function removed(id: string) {
    setDeleting(null);
    const target = new URL(historyHref(id), window.location.origin);
    const current = new URL(window.location.href);
    if (
      current.pathname === target.pathname &&
      current.searchParams.get("s") === target.searchParams.get("s")
    ) {
      window.location.replace("/");
      return;
    }
    setChats((value) => value.filter((chat) => chat.id !== id));
    hideTip();
    panelRef.current?.focus({ preventScroll: true });
    void load();
  }

  const filtered = category !== "all" || debounced !== "";
  const empty = status === "idle" && chats.length === 0;

  return (
    <div className={className ? `${styles.root} ${className}` : styles.root} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={
          triggerClassName ??
          (triggerStyle === "text" ? `${styles.trigger} ${styles.triggerText}` : styles.trigger)
        }
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        onClick={() => setOpen((value) => !value)}
      >
        {triggerContent ?? (
          <>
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
          </>
        )}
      </button>

      {open ? (
        <>
          <div className={styles.scrim} aria-hidden="true" onClick={() => setOpen(false)} />
          <span className={styles.arrow} aria-hidden="true" />
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className={styles.panel}
          >
            <h2 id={titleId} className={styles.srOnly}>
              {copy.title}
            </h2>

            <div
              className={styles.catsWrap}
              data-fade-start={fade.start || undefined}
              data-fade-end={fade.end || undefined}
            >
              {/* biome-ignore lint/a11y/useSemanticElements: fieldset + yatay kaydirma tarayicilarda tutarsiz; kayan serit div ister. */}
              <div
                ref={catsRef}
                className={styles.cats}
                role="group"
                aria-label={copy.categoriesLabel}
                onScroll={updateFade}
              >
                {shown.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={styles.cat}
                    aria-pressed={category === key}
                    onClick={() => setCategory(key)}
                  >
                    <span data-reserve-label={copy.categories[key]}>{copy.categories[key]}</span>
                  </button>
                ))}
              </div>
            </div>

            <div
              className={styles.body}
              ref={bodyRef}
              aria-busy={status === "loading"}
              onScroll={hideTip}
            >
              {chats.length > 0 ? (
                // biome-ignore lint/a11y/noRedundantRoles: `list-style: none` Safari/VoiceOver'da liste rolunu dusurur.
                <ul role="list" className={styles.list}>
                  {chats.map((chat) => (
                    <li key={chat.id} className={styles.item}>
                      <a
                        href={historyHref(chat.id)}
                        className={styles.link}
                        onMouseEnter={(event) => showTip(event, chat.title)}
                        onFocus={(event) => showTip(event, chat.title)}
                        onMouseLeave={hideTip}
                        onBlur={hideTip}
                      >
                        <span className={styles.thumb}>
                          {chat.imageUrl && !broken.has(chat.id) ? (
                            <img
                              src={chat.imageUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onError={() => setBroken((prev) => new Set(prev).add(chat.id))}
                            />
                          ) : (
                            <ChatBubbleIcon size={20} className={styles.placeholder} />
                          )}
                        </span>
                        <span className={styles.copy}>
                          <span className={styles.name} data-name="">
                            {chat.title}
                          </span>
                          <span className={styles.meta}>{relativeTimeLabel(chat.at)}</span>
                        </span>
                        {deletion ? null : (
                          <ChevronRightIcon size={20} className={styles.chevron} />
                        )}
                      </a>
                      {deletion ? (
                        <button
                          type="button"
                          className={`${styles.iconButton} ${styles.delete}`}
                          aria-label={`${deletion.copy.open}: ${chat.title}`}
                          onClick={() => {
                            hideTip();
                            setDeleting(chat);
                          }}
                        >
                          <TrashIcon size={20} />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}

              {status === "loading" && chats.length === 0 ? (
                <p className={styles.note} role="status">
                  {copy.loading}
                </p>
              ) : null}
              {status === "error" ? (
                <p className={styles.note} role="alert">
                  {copy.error}{" "}
                  <button type="button" className={styles.textButton} onClick={() => void load()}>
                    {copy.retry}
                  </button>
                </p>
              ) : null}
              {empty ? (
                <p className={styles.note}>{filtered ? copy.emptyFiltered : copy.empty}</p>
              ) : null}
            </div>

            {tip ? (
              <span
                className={styles.tip}
                aria-hidden="true"
                style={{
                  top: tip.top,
                  left: tip.left,
                  transform: tipFlipRef.current ? "translateY(-100%)" : undefined,
                }}
              >
                {tip.text}
              </span>
            ) : null}

            <div className={styles.foot}>
              {searching ? (
                <label className={styles.search}>
                  <SearchIcon size={20} />
                  <span className={styles.srOnly}>{copy.searchLabel}</span>
                  <input
                    ref={searchRef}
                    type="search"
                    value={query}
                    maxLength={80}
                    placeholder={copy.searchPlaceholder}
                    autoComplete="off"
                    onChange={(event) => setQuery(event.target.value)}
                    onBlur={() => {
                      if (!query.trim()) setSearching(false);
                    }}
                  />
                </label>
              ) : (
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={copy.searchOpen}
                  onClick={() => setSearching(true)}
                >
                  <SearchIcon size={20} />
                </button>
              )}
              {pageCount > 1 ? (
                <nav className={styles.pager} aria-label={copy.pageLabel}>
                  <button
                    type="button"
                    className={styles.pagerButton}
                    aria-label={copy.prevPage}
                    disabled={page <= 1 || status === "loading"}
                    onClick={() => setPage((value) => Math.max(1, value - 1))}
                  >
                    <ChevronLeftIcon size={20} />
                  </button>
                  <span className={styles.pagerLabel} aria-live="polite">
                    {page} / {pageCount}
                  </span>
                  <button
                    type="button"
                    className={styles.pagerButton}
                    aria-label={copy.nextPage}
                    disabled={page >= pageCount || status === "loading"}
                    onClick={() => setPage((value) => value + 1)}
                  >
                    <ChevronRightIcon size={20} />
                  </button>
                </nav>
              ) : null}
            </div>
          </div>
        </>
      ) : null}

      {open && deletion && deleting ? (
        <DeleteChatDialog
          copy={deletion.copy}
          action={deletion.action}
          conversationId={deleting.id}
          chatTitle={deleting.title}
          onDeleted={() => removed(deleting.id)}
          onDismiss={(gone) => (gone ? removed(deleting.id) : setDeleting(null))}
        />
      ) : null}
    </div>
  );
}
