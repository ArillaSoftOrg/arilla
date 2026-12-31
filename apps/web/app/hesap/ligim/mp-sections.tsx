/** ManiPuan bolumleri (karar 0375). Yalniz sunucunun kesinlestirdigi degerler gosterilir. */
import { MP_INVITE, type MpEntry, type MpOverview } from "@arilla/core";
import Link from "next/link";
import styles from "./league.module.css";
import { formatMoment } from "./league-copy.ts";

const CATEGORY_LABELS: Record<MpEntry["category"], string> = {
  one_time: "Tek seferlik görev",
  daily: "Günlük görev",
  streak: "Kullanım serisi",
  contribution: "Katkı",
  achievement: "Başarım",
  invite: "Arkadaş daveti",
  purchase: "Alışveriş",
  spend: "Ödül kullanımı",
  reversal: "Düzeltme",
};
const FILTERS = ["daily", "streak", "one_time", "contribution", "achievement"] as const;

export function MpTasks({ points }: { points: MpOverview }) {
  const open = points.oneTime.filter((task) => !task.done);
  const done = points.oneTime.filter((task) => task.done);
  const row = (task: MpOverview["oneTime"][number]) => (
    <li key={task.key} className={styles.row} data-state={task.done ? "active" : "open"}>
      <span className={styles.rowTitle}>
        {task.title}
        <span className={styles.hint}>
          +{task.mp} MP · {task.done ? "Tamamlandı" : "Bir kez"}
        </span>
      </span>
      {task.done ? (
        <span className={styles.rowMeta}>✓</span>
      ) : (
        <Link href={task.href} className={styles.cta}>
          Başla
        </Link>
      )}
    </li>
  );
  const { streak } = points;
  return (
    <>
      <section className={styles.block} aria-labelledby="mp-seri">
        <h2 id="mp-seri" className={styles.heading}>
          Kullanım serisi
        </h2>
        <p className={styles.status}>
          {streak.current} gün üst üste · en uzun serin {streak.best} gün
        </p>
        <p className={styles.hint}>
          {streak.next && streak.used30 < streak.cap30
            ? `Döngünün ${streak.next.day}. gününde +${Math.min(streak.next.mp, streak.cap30 - streak.used30)} MP. `
            : ""}
          Son 30 günde seri ödülü: {streak.used30} / {streak.cap30} MP. Döngü 30 günde bir yeniden
          başlar.
        </p>
      </section>
      <section className={styles.block} aria-labelledby="mp-bir-kez">
        <h2 id="mp-bir-kez" className={styles.heading}>
          Tek seferlik
        </h2>
        <ul className={styles.list}>{open.slice(0, 3).map(row)}</ul>
        {open.length > 3 || done.length > 0 ? (
          <details>
            <summary className={styles.link}>Tümünü gör</summary>
            <ul className={styles.list}>{[...open.slice(3), ...done].map(row)}</ul>
          </details>
        ) : null}
      </section>
      {points.invite ? (
        <section className={styles.block} aria-labelledby="mp-davet">
          <h2 id="mp-davet" className={styles.heading}>
            Arkadaş daveti
          </h2>
          <p className={styles.status}>
            Bu ay {points.invite.invitees} / {points.invite.inviteeCap} davetliden{" "}
            {points.invite.used} / {points.invite.cap} MP
          </p>
          <p className={styles.hint}>
            Yeni üye olan davetlin ilk araştırmasını yapınca sana +{MP_INVITE.first}, ona +
            {MP_INVITE.invitee} MP. 3 farklı günde +{MP_INVITE.days3}, 7 günde +{MP_INVITE.days7},
            kayıttan sonraki {MP_INVITE.window} günde 15 aktif günde +{MP_INVITE.days15}, kesinleşen
            ilk alışverişinde +{MP_INVITE.purchase} MP. Davetli başına en fazla{" "}
            {MP_INVITE.perInvitee}, ayda en fazla {MP_INVITE.invitees} davetli ve{" "}
            {MP_INVITE.perMonth} MP. Bağlantı paylaşmak ve üye olmak tek başına puan kazandırmaz.
          </p>
          <Link href="/hesap#hesap-davet" className={styles.link}>
            Davet bağlantım
          </Link>
        </section>
      ) : null}
      <section className={styles.block} aria-labelledby="mp-katki">
        <h2 id="mp-katki" className={styles.heading}>
          Katkılar
        </h2>
        <p className={styles.hint}>
          Bu takvim ayında {points.contribution.used} / {points.contribution.cap} MP. Sonuç
          değerlendirmesi +1 MP (haftada 3), tamamlanan anket +10 MP. Değerlendirmenin olumlu olması
          gerekmez.
        </p>
      </section>
    </>
  );
}

export function MpAchievements({ points }: { points: MpOverview }) {
  const unlocked = points.achievements.filter((item) => item.unlockedAt);
  const locked = points.achievements
    .filter((item) => !item.unlockedAt)
    .sort((a, b) => b.progress / b.threshold - a.progress / a.threshold);
  const item = (entry: MpOverview["achievements"][number]) => (
    <li key={entry.key} className={styles.row}>
      <span className={styles.rowTitle}>
        {entry.title}
        <span className={styles.hint}>
          {entry.unlockedAt
            ? formatMoment(entry.unlockedAt)
            : `${entry.progress} / ${entry.threshold}`}
        </span>
      </span>
      <span className={styles.rowMeta}>+{entry.mp} MP</span>
    </li>
  );
  return (
    <section className={styles.block} aria-labelledby="mp-basarim">
      <h2 id="mp-basarim" className={styles.heading}>
        Başarımlar: {unlocked.length} / {points.achievements.length}
      </h2>
      <p className={styles.hint}>En yakın hedeflerin</p>
      <ul className={styles.list}>{locked.slice(0, 3).map(item)}</ul>
      {unlocked.length > 0 ? <ul className={styles.list}>{unlocked.map(item)}</ul> : null}
      <details>
        <summary className={styles.link}>Tüm kilitli başarımlar</summary>
        <ul className={styles.list}>{locked.slice(3).map(item)}</ul>
      </details>
    </section>
  );
}

export function MpSection({ points, filter }: { points: MpOverview; filter?: string }) {
  const active = FILTERS.find((key) => key === filter);
  const entries = active
    ? points.entries.filter((entry) => entry.category === active)
    : points.entries;
  return (
    <>
      <section className={styles.card} aria-labelledby="mp-bakiye">
        <h2 id="mp-bakiye" className={styles.cardName}>
          {points.balance} MP
        </h2>
        <p className={styles.hint}>
          Kullanılabilir ManiPuan. Bugün günlük görevlerden {points.today.used} / {points.today.cap}{" "}
          MP, bu ay {points.month.used} / {points.month.cap} MP. ManiPuan haftalık sıfırlanmaz.
        </p>
        {points.pendingPurchase ? (
          <p className={styles.hint}>
            Kesinleşmeyi bekleyen alışveriş puanı: {points.pendingPurchase} MP. Henüz kullanılamaz.
          </p>
        ) : null}
        {points.badge.unlocked ? (
          <p className={styles.hint}>ManiPuan rozeti açık ({points.badge.at} MP).</p>
        ) : null}
        {points.earning ? null : (
          <p className={styles.status}>Yeni ManiPuan kazanımı şu an kapalı. Bakiyen korunuyor.</p>
        )}
      </section>
      <section className={styles.block} aria-labelledby="mp-hareket">
        <h2 id="mp-hareket" className={styles.heading}>
          ManiPuan hareketleri
        </h2>
        <nav className={styles.tabs} aria-label="Hareket filtresi">
          {[undefined, ...FILTERS].map((key) => (
            <Link
              key={key ?? "all"}
              href={`/hesap/ligim?bolum=puanlar${key ? `&tur=${key}` : ""}`}
              className={styles.tab}
              aria-current={key === active ? "true" : undefined}
              replace
              scroll={false}
            >
              <span data-reserve-label={key ? CATEGORY_LABELS[key] : "Tümü"}>
                {key ? CATEGORY_LABELS[key] : "Tümü"}
              </span>
            </Link>
          ))}
        </nav>
        {entries.length === 0 ? (
          <p className={styles.hint}>Bu görünümde ManiPuan hareketi yok.</p>
        ) : (
          <ul className={styles.list}>
            {entries.map((entry) => (
              <li key={entry.key} className={styles.row}>
                <span className={styles.rowTitle}>
                  {entry.reason}
                  <span className={styles.hint}>
                    {CATEGORY_LABELS[entry.category]} · {formatMoment(entry.createdAt)} · Kesinleşti
                  </span>
                </span>
                <span className={styles.rowMeta}>
                  <strong>
                    {entry.amount > 0 ? "+" : ""}
                    {entry.amount} MP
                  </strong>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
