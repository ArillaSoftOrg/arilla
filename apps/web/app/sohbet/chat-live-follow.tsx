import { type ChatLivePayload, defaultLiveSessionStore, readLiveEntry } from "@arilla/core";
import styles from "./chat-live.module.css";
import { CHAT_LIVE_FOLLOW_COPY as C, formatLiveKurus } from "./chat-live-model.ts";

/**
 * Harici ürünlerin takip blokları (karar 0323): karşılaştırma tablosu ve fiyat özeti. İçerik oturum deposundadır
 * (veritabanında değil); süre dolduysa dürüstçe söylenir. Teknik özellik, stok ya da varyant uydurulmaz: olmayan bilgi
 * "bilinmiyor" yazılır. Model çağrısı yoktur.
 */
export async function ChatLiveFollow({
  live,
  conversationId,
}: {
  live: ChatLivePayload;
  conversationId: string;
}) {
  const follow = live.follow;
  if (!follow || follow.outcome !== "ok" || follow.entry === null) return null;
  const entry = await readLiveEntry(defaultLiveSessionStore(), conversationId, follow.entry);
  if (entry === null) return <p className={styles.note}>{C.expired}</p>;

  const ai = (entry.ai ?? null) as AiView | null;
  const aiBlock = ai ? (
    <AiBlock ai={ai} />
  ) : follow.ai === "unavailable" ? (
    <p className={styles.note}>{C.aiUnavailable}</p>
  ) : null;

  if (entry.kind === "compare") {
    const { comparison } = entry;
    const keys = ["capacity", "volume", "color", "line", "model"] as const;
    return (
      <section className={styles.block} aria-label={C.compareTitle}>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption className={styles.note}>{C.compareTitle}</caption>
            <thead>
              <tr>
                <th scope="col" />
                {comparison.rows.map((row) => (
                  <th scope="col" key={JSON.stringify(row.id)}>
                    {row.title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">{C.source}</th>
                {comparison.rows.map((row) => (
                  <td key={JSON.stringify(row.id)}>
                    {row.id.kind === "catalog" ? C.sourceCatalog : C.sourceLive}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">{C.price}</th>
                {comparison.rows.map((row) => (
                  <td key={JSON.stringify(row.id)}>
                    {formatLiveKurus(row.priceKurus) ?? C.unknown}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">{C.sellers}</th>
                {comparison.rows.map((row) => (
                  <td key={JSON.stringify(row.id)}>{row.sellers.join(", ") || C.unknown}</td>
                ))}
              </tr>
              {keys.map((key) => (
                <tr key={key}>
                  <th scope="row">{comparison.rows[0]?.facts.find((f) => f.key === key)?.label}</th>
                  {comparison.rows.map((row) => (
                    <td key={JSON.stringify(row.id)}>
                      {row.facts.find((f) => f.key === key)?.value ?? C.unknown}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {comparison.priceGap ? (
          <p className={styles.note}>
            {C.gap(formatLiveKurus(comparison.priceGap.gapKurus) ?? "")}
          </p>
        ) : null}
        {comparison.differences.length > 0 ? (
          <div>
            <p className={styles.note}>{C.differences}</p>
            <ul>
              {comparison.differences.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <ul>
          {[...comparison.unknowns, ...comparison.notes].map((n) => (
            <li key={n} className={styles.note}>
              {n}
            </li>
          ))}
        </ul>
        {aiBlock}
      </section>
    );
  }

  const { facts } = entry;
  return (
    <section className={styles.block} aria-label={C.adviceTitle}>
      {facts.lowest ? (
        <p>
          {C.lowest}: {formatLiveKurus(facts.lowest.priceKurus)} · {facts.lowest.title}
        </p>
      ) : null}
      {facts.highest ? (
        <p>
          {C.highest}: {formatLiveKurus(facts.highest.priceKurus)} · {facts.highest.title}
        </p>
      ) : null}
      {facts.spreadKurus !== null ? (
        <p className={styles.note}>{C.spread(formatLiveKurus(facts.spreadKurus) ?? "")}</p>
      ) : null}
      <ul>
        {facts.notes.map((n) => (
          <li key={n} className={styles.note}>
            {n}
          </li>
        ))}
      </ul>
      {aiBlock}
    </section>
  );
}

type AiView = {
  summary: string | null;
  picks: {
    item: string;
    productId: number | null;
    liveRef?: string | null;
    source?: "catalog" | "live_web";
    title: string;
    store: string | null;
    priceTry: number | null;
    label: string;
    reason: string;
    caveat: string | null;
  }[];
  notes: string[];
  advice: string | null;
};

/** Doğrulanmış değerlendirme: sunucu doğrulayıcıdan geçmiş çıktı; kaynak etiketi her önerinde görünür. */
function AiBlock({ ai }: { ai: AiView }) {
  return (
    <section className={styles.block} aria-label={C.aiTitle}>
      <p className={styles.note}>
        {C.aiTitle} · {C.aiNote}
      </p>
      {ai.summary ? <p>{ai.summary}</p> : null}
      {ai.picks.length > 0 ? (
        <div>
          <p className={styles.note}>{C.aiPicks}</p>
          <ul className={styles.list}>
            {ai.picks.map((pick) => (
              <li
                key={pick.item}
                className={styles.card}
                data-ai-pick={pick.liveRef ?? pick.productId}
              >
                <span className={styles.badge}>
                  {pick.source === "live_web" ? C.sourceLive : C.sourceCatalog}
                </span>
                <p className={styles.title}>{pick.title}</p>
                <p className={styles.note}>
                  {pick.label}
                  {pick.priceTry !== null ? ` · ${formatLiveKurus(pick.priceTry * 100)}` : ""}
                  {pick.store ? ` · ${pick.store}` : ""}
                </p>
                <p>{pick.reason}</p>
                {pick.caveat ? <p className={styles.note}>{pick.caveat}</p> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {ai.advice ? <p>{ai.advice}</p> : null}
      {ai.notes.length > 0 ? (
        <ul>
          {ai.notes.map((n) => (
            <li key={n} className={styles.note}>
              {n}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
