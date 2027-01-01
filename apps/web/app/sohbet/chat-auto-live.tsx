import type { AutoLivePayload } from "@arilla/core";
import { autoLiveSections } from "@arilla/core/chat-auto-sections";
import styles from "./chat-live.module.css";
import { CHAT_LIVE_AUTO_COPY } from "./chat-live-model.ts";
import { ChatLiveResults } from "./chat-live-results.tsx";

/**
 * Karar 0357: katalogda bulunamayan, güvenilir biçimde tanımlanmış ürün için kullanıcı istemeden yapılan Google Shopping
 * aramasının sonucu. Tam karşılıklar ve benzerler AYRI bölümlerde; fotoğrafta birden çok ürün varsa her ürün kendi
 * başlığı altında. Kartlar, "Mağaza bağlantısını getir" ve tıklama kaydı mevcut canlı kart bileşenindendir
 * (`ChatLiveResults`). Veri ≤ 30 dk oturum kaydıdır, veritabanında tutulmaz.
 */
export async function ChatAutoLiveResults({
  payload,
  conversationId,
  headingId,
}: {
  payload: AutoLivePayload;
  conversationId: string;
  headingId: string;
}) {
  return (
    <div className={styles.block} data-auto-live="true">
      <p className={styles.note}>{CHAT_LIVE_AUTO_COPY.intro}</p>
      {autoLiveSections(payload).map((section) =>
        section.kind === "note" ? (
          <p key={section.key} className={styles.note}>
            {section.text}
          </p>
        ) : (
          <ChatLiveResults
            key={section.key}
            live={section.live}
            conversationId={conversationId}
            headingId={`${headingId}-${section.key}`}
            title={section.title}
          />
        ),
      )}
    </div>
  );
}
