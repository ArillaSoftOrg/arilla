import type { AutoLivePayload } from "@arilla/core";
import styles from "./chat-live.module.css";
import { CHAT_LIVE_AUTO_COPY } from "./chat-live-model.ts";
import { ChatLiveResults } from "./chat-live-results.tsx";

/**
 * Karar 0357: katalogda bulunamayan, güvenilir biçimde tanımlanmış ürün için kullanıcı istemeden yapılan Google Shopping
 * aramasının sonucu. Tam karşılıklar ve benzerler AYRI bölümlerde; kartlar, "Mağaza bağlantısını getir" ve tıklama
 * kaydı mevcut canlı kart bileşenindendir (`ChatLiveResults`). Veri ≤ 30 dk oturum kaydıdır, veritabanında tutulmaz.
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
  const { live, exactRefs, similarRefs } = payload;
  if (live.status === "empty") {
    return <p className={styles.note}>{CHAT_LIVE_AUTO_COPY.noneFound}</p>;
  }
  if (live.status !== "ok" || live.refs.length === 0) return null;
  return (
    <div className={styles.block} data-auto-live="true">
      <p className={styles.note}>{CHAT_LIVE_AUTO_COPY.intro}</p>
      {exactRefs.length > 0 ? (
        <ChatLiveResults
          live={{ ...live, refs: exactRefs }}
          conversationId={conversationId}
          headingId={`${headingId}-tam`}
          title={CHAT_LIVE_AUTO_COPY.exactTitle}
        />
      ) : (
        <p className={styles.note}>{CHAT_LIVE_AUTO_COPY.noExact}</p>
      )}
      {similarRefs.length > 0 ? (
        <ChatLiveResults
          live={{ ...live, refs: similarRefs }}
          conversationId={conversationId}
          headingId={`${headingId}-benzer`}
          title={CHAT_LIVE_AUTO_COPY.similarTitle}
        />
      ) : null}
    </div>
  );
}
