import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import styles from "./chat-markdown.module.css";

/**
 * Asistan metni (karar 0274): güvenli Markdown/GFM. Ham HTML çizilmez (`skipHtml`), görsel yoktur.
 * Yalnız site içi bağlantı tıklanır: dış mağaza bağlantısı `click` kaydı olmadan verilemez
 * (CLAUDE.md kural 8), bu yüzden dış ve `javascript:` adresleri düz metin kalır.
 */
const INTERNAL_HREF = /^(?:\/(?![/\\])|#)/;

const COMPONENTS: Components = {
  h1: ({ children }) => <h3>{children}</h3>,
  h2: ({ children }) => <h3>{children}</h3>,
  h3: ({ children }) => <h4>{children}</h4>,
  h4: ({ children }) => <h4>{children}</h4>,
  h5: ({ children }) => <h4>{children}</h4>,
  h6: ({ children }) => <h4>{children}</h4>,
  a: ({ href, children }) =>
    href && INTERNAL_HREF.test(href) ? <a href={href}>{children}</a> : <span>{children}</span>,
  // Dar ekranda tablo sayfayı taşırmaz, kendi kutusunda kayar; klavyeyle de kaydırılır.
  table: ({ children }) => (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: kaydırılabilir bölge odaklanabilmeli.
    <section className={styles.tableScroll} tabIndex={0} aria-label="Tablo">
      <table>{children}</table>
    </section>
  ),
};

export function ChatMarkdown({ text }: { text: string }) {
  return (
    <div className={styles.markdown}>
      <Markdown
        remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
        components={COMPONENTS}
        disallowedElements={["img"]}
        skipHtml
      >
        {text}
      </Markdown>
    </div>
  );
}
