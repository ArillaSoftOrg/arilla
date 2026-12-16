import { CHAT_COPY } from "./chat-copy.ts";
import { ChatMarkdown } from "./chat-markdown.tsx";
import styles from "./sohbet.module.css";

const fold = (text: string) => text.toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}]+/gu, "");

/** `own` içinde zaten gösterilen metinler çıkarılır (yalnız aynı metin tekrarı; farklı anlam korunur). */
export function withoutShown(texts: readonly string[], own: readonly string[]): string[] {
  const taken = new Set(own.map(fold));
  return texts.filter((text) => !taken.has(fold(text)));
}

/**
 * Genel rehber metni (karar 0308): sabit başlık yok; metin normal yanıtın doğal devamıdır. Bölüm
 * yalnız ekran okuyucu için etiketlenir. Modelin kendi Markdown başlıkları `ChatMarkdown` ile korunur.
 */
export function GuidanceText({ texts }: { texts: readonly string[] }) {
  if (texts.length === 0) return null;
  return (
    <section className={styles.guidance} aria-label={CHAT_COPY.guidanceLabel} data-copy-source="">
      {texts.map((text) => (
        <ChatMarkdown key={text} text={text} />
      ))}
    </section>
  );
}
