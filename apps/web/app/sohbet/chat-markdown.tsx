"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import styles from "./chat-markdown.module.css";
import { holdUntilDue, rehypeReveal, revealElapsed, revealRemaining } from "./chat-reveal.ts";

/** Sohbetin mobil kırılımı (`chat-markdown.module.css` ile aynı). */
const NARROW = "(max-width: 639.98px)";

const RevealContext = createContext<string | null>(null);

/** İçindeki asistan metinleri okuma hızında görünür (`turn`); `null`: hemen. */
export function RevealTurn({ turn, children }: { turn: string | null; children?: ReactNode }) {
  return <RevealContext.Provider value={turn}>{children}</RevealContext.Provider>;
}

/**
 * Karar 0348: çocuklar, kendinden önceki metnin gösterimi bitmeden çizilmez ve yer kaplamaz (ürün
 * kartları okunan metni bölmez). İşaretsiz turda (geçmiş, yenileme) ve azaltılmış harekette hemen
 * çizilir. `step` değişince (araya yeni metin girince) yeniden beklenir.
 */
export function AfterReveal({ step = 0, children }: { step?: number; children: ReactNode }) {
  const turn = useContext(RevealContext);
  const [shown, setShown] = useState<number | null>(() =>
    turn === null || revealRemaining(turn, performance.now()) === 0 ? step : null,
  );
  useEffect(() => {
    if (turn === null || shown === step) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setShown(step);
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      const left = revealRemaining(turn, performance.now());
      if (left === 0) setShown(step);
      else timer = setTimeout(check, left);
    };
    check();
    return () => clearTimeout(timer);
  }, [turn, step, shown]);
  return turn === null || shown === step ? <>{children}</> : null;
}

/**
 * Asistan metni (karar 0274): güvenli Markdown/GFM. Ham HTML çizilmez (`skipHtml`), görsel yoktur.
 * Yalnız site içi bağlantı tıklanır: dış mağaza bağlantısı `click` kaydı olmadan verilemez
 * (CLAUDE.md kural 8), bu yüzden dış ve `javascript:` adresleri düz metin kalır.
 */
const INTERNAL_HREF = /^(?:\/(?![/\\])|#)/;

const COMPONENTS: Components = {
  h1: ({ node: _, ...props }) => <h3 {...props} />,
  h2: ({ node: _, ...props }) => <h3 {...props} />,
  h3: ({ node: _, ...props }) => <h4 {...props} />,
  h4: ({ node: _, ...props }) => <h4 {...props} />,
  h5: ({ node: _, ...props }) => <h4 {...props} />,
  h6: ({ node: _, ...props }) => <h4 {...props} />,
  a: ({ href, children }) =>
    href && INTERNAL_HREF.test(href) ? <a href={href}>{children}</a> : <span>{children}</span>,
  // Dar ekranda tablo sayfayı taşırmaz, kendi kutusunda kayar; klavyeyle de kaydırılır.
  table: ({ node, children, className, style }) => (
    <section
      className={[styles.tableScroll, className].filter(Boolean).join(" ")}
      style={style}
      data-at={node?.properties?.dataAt as number | undefined}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: kaydırılabilir bölge odaklanabilmeli.
      tabIndex={0}
      aria-label="Tablo"
    >
      <table>{children}</table>
    </section>
  ),
};

export function ChatMarkdown({ text }: { text: string }) {
  const turn = useContext(RevealContext);
  // Gecikmeler blok başına bir kez hesaplanır; yeniden çizim süren geçişi kaydırmaz.
  const elapsed = useMemo(
    () => (turn ? revealElapsed(turn, text, performance.now()) : null),
    [turn, text],
  );
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (elapsed === null || !root.current || !window.matchMedia?.(NARROW).matches) return;
    return holdUntilDue(root.current, elapsed);
  }, [elapsed]);
  return (
    <div ref={root} className={styles.markdown} data-markdown="">
      <Markdown
        remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
        components={COMPONENTS}
        rehypePlugins={
          elapsed === null
            ? []
            : [[rehypeReveal, { elapsed, className: styles.reveal ?? "reveal" }]]
        }
        disallowedElements={["img"]}
        skipHtml
      >
        {text}
      </Markdown>
    </div>
  );
}
