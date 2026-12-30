import type { AutoLiveGroup, AutoLivePayload } from "@arilla/core";
import styles from "./chat-live.module.css";
import { CHAT_LIVE_AUTO_COPY } from "./chat-live-model.ts";
import { ChatLiveResults } from "./chat-live-results.tsx";

/**
 * Karar 0357: katalogda bulunamayan, güvenilir biçimde tanımlanmış ürün için kullanıcı istemeden yapılan Google Shopping
 * aramasının sonucu. Tam karşılıklar ve benzerler AYRI bölümlerde; fotoğrafta birden çok ürün varsa her ürün kendi
 * başlığı altında. Kartlar, "Mağaza bağlantısını getir" ve tıklama kaydı mevcut canlı kart bileşenindendir
 * (`ChatLiveResults`). Veri ≤ 30 dk oturum kaydıdır, veritabanında tutulmaz.
 */
async function Group({
  group,
  many,
  conversationId,
  headingId,
}: {
  group: AutoLiveGroup;
  many: boolean;
  conversationId: string;
  headingId: string;
}) {
  const { live, exactRefs, similarRefs, target } = group;
  const name = many && target ? target : null;
  if (live.status === "empty") {
    return (
      <p className={styles.note}>
        {name ? CHAT_LIVE_AUTO_COPY.noneFoundFor(name) : CHAT_LIVE_AUTO_COPY.noneFound}
      </p>
    );
  }
  if (live.status !== "ok" || live.refs.length === 0) return null;
  return (
    <>
      {exactRefs.length > 0 ? (
        <ChatLiveResults
          live={{ ...live, refs: exactRefs }}
          conversationId={conversationId}
          headingId={`${headingId}-tam`}
          title={name ? CHAT_LIVE_AUTO_COPY.exactTitleFor(name) : CHAT_LIVE_AUTO_COPY.exactTitle}
        />
      ) : (
        <p className={styles.note}>
          {name ? CHAT_LIVE_AUTO_COPY.noExactFor(name) : CHAT_LIVE_AUTO_COPY.noExact}
        </p>
      )}
      {similarRefs.length > 0 ? (
        <ChatLiveResults
          live={{ ...live, refs: similarRefs }}
          conversationId={conversationId}
          headingId={`${headingId}-benzer`}
          title={
            name ? CHAT_LIVE_AUTO_COPY.similarTitleFor(name) : CHAT_LIVE_AUTO_COPY.similarTitle
          }
        />
      ) : null}
    </>
  );
}

export async function ChatAutoLiveResults({
  payload,
  conversationId,
  headingId,
}: {
  payload: AutoLivePayload;
  conversationId: string;
  headingId: string;
}) {
  const many = payload.groups.length > 1;
  return (
    <div className={styles.block} data-auto-live="true">
      <p className={styles.note}>{CHAT_LIVE_AUTO_COPY.intro}</p>
      {payload.groups.map((group, index) => (
        <Group
          // biome-ignore lint/suspicious/noArrayIndexKey: gruplar sıralı ve değişmez (en çok 2)
          key={index}
          group={group}
          many={many}
          conversationId={conversationId}
          headingId={`${headingId}-${index}`}
        />
      ))}
    </div>
  );
}
