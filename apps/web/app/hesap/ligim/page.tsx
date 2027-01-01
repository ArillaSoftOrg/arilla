import {
  getLeagueOverview,
  getMpOverview,
  isLeagueEnabled,
  type LeagueOverview,
  type MpOverview,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "../../lib/dal.ts";
import { withdrawAdultAction } from "./actions.ts";
import { AdultDeclaration } from "./adult-declaration-client.tsx";
import styles from "./league.module.css";
import {
  DAY_STATE_LABELS,
  entryLabel,
  formatDay,
  formatMoment,
  formatRange,
  formatWeekday,
  OUTCOME_LABELS,
  remainingText,
} from "./league-copy.ts";
import { LeagueIcon } from "./league-icons.tsx";
import { LeagueRefresh, PointsNotice, WeeklyResult } from "./league-live-client.tsx";
import { LeagueProgress } from "./league-progress.tsx";
import { MpAchievements, MpSection, MpTasks } from "./mp-sections.tsx";

export const metadata: Metadata = {
  title: "Ligim",
  robots: { index: false, follow: false },
};

const SECTIONS = [
  ["ligim", "Ligim"],
  ["gorevler", "Görevler"],
  ["basarimlar", "Başarımlar"],
  ["puanlar", "Puan geçmişi"],
] as const;
type SectionKey = (typeof SECTIONS)[number][0];

/** `/hesap/ligim` (karar 0381). Secili bolum adrestedir; yenilemede korunur. */
export default async function LigimPage({
  searchParams,
}: {
  searchParams: Promise<{ bolum?: string; gecmis?: string; tur?: string }>;
}) {
  const user = await requireUser();
  if (!isLeagueEnabled(user.id)) notFound();
  const { bolum, gecmis, tur } = await searchParams;
  // `lp`: MP aciksa lig puani hareketleri ayri adrestedir (iki defter karistirilmaz).
  const section: SectionKey | "lp" =
    bolum === "lp" ? "lp" : (SECTIONS.find(([key]) => key === bolum)?.[0] ?? "ligim");
  // Hata `error.tsx`e gider: sifir bakiye ya da dusmus lig gosterilmez.
  const overview = await getLeagueOverview(getDatabase(), user.id);
  if (!overview) notFound();
  const mp = await getMpOverview(getDatabase(), user.id);
  // 18+ beyani yoksa bakiye ve gorevler yerine beyan karti cizilir (karar 0403).
  const points = mp?.adultDeclared ? mp : null;

  return (
    <div className={styles.page}>
      <LeagueRefresh nextDayAt={overview.nextDayAt} />
      <nav className={styles.breadcrumb} aria-label="Konum">
        <Link href="/hesap" className={styles.link}>
          Hesabım
        </Link>{" "}
        › Ligim
      </nav>
      <h1 className={styles.title}>Ligim</h1>
      <nav className={styles.tabs} aria-label="Bölümler">
        {SECTIONS.map(([key, label]) => (
          <Link
            key={key}
            href={key === "ligim" ? "/hesap/ligim" : `/hesap/ligim?bolum=${key}`}
            className={styles.tab}
            aria-current={key === section ? "page" : undefined}
            replace
          >
            <span data-reserve-label={key === "puanlar" && points ? "ManiPuan" : label}>
              {key === "puanlar" && points ? "ManiPuan" : label}
            </span>
          </Link>
        ))}
      </nav>
      {overview.weeklyResult ? <WeeklyResult {...overview.weeklyResult} /> : null}
      {points?.notice ? <PointsNotice key={points.notice.lastId} {...points.notice} /> : null}
      {mp && !mp.adultDeclared ? <AdultDeclaration /> : null}
      {section === "ligim" ? <LeagueSection overview={overview} all={gecmis === "tum"} /> : null}
      {section === "ligim" && points ? (
        <Link href="/hesap/ligim?bolum=lp" className={styles.link}>
          Lig puanı hareketleri
        </Link>
      ) : null}
      {section === "gorevler" ? (
        <>
          <TaskSection overview={overview} points={points} />
          {points ? <MpTasks points={points} /> : null}
        </>
      ) : null}
      {section === "basarimlar" ? (
        <>
          <BadgeSection overview={overview} />
          {points ? <MpAchievements points={points} /> : null}
        </>
      ) : null}
      {section === "puanlar" && points ? (
        <>
          <MpSection points={points} filter={tur} />
          <form action={withdrawAdultAction}>
            <p className={styles.hint}>ManiPuan 18 yaş ve üzeri içindir.</p>
            <button type="submit" className={styles.dismiss}>
              18+ beyanımı geri al
            </button>
          </form>
        </>
      ) : null}
      {section === "lp" || (section === "puanlar" && !points) ? (
        <EntrySection overview={overview} />
      ) : null}
    </div>
  );
}

function LeagueSection({ overview, all }: { overview: LeagueOverview; all: boolean }) {
  const weeks = all ? overview.history : overview.history.slice(0, 4);
  return (
    <>
      <section className={styles.card} aria-labelledby="lig-simdi">
        <div className={styles.cardHead}>
          <span className={styles.icon}>
            <LeagueIcon league={overview.league.key} size={28} />
          </span>
          <h2 id="lig-simdi" className={styles.cardName}>
            {overview.league.name}
          </h2>
        </div>
        <p className={styles.hint}>En yüksek ligin: {overview.best.name}</p>
        <LeagueProgress overview={overview} />
        <p className={styles.status}>{overview.status.message}</p>
        {overview.status.note ? <p className={styles.hint}>{overview.status.note}</p> : null}
        <p className={styles.hint}>
          {formatRange(overview.weekStart, overview.weekEnd)} · {remainingText(overview.weekEndsAt)}{" "}
          · Pazartesi 00.00'da yenilenir
        </p>
      </section>

      <section className={styles.block} aria-labelledby="lig-hafta">
        <h2 id="lig-hafta" className={styles.heading}>
          Bu hafta
        </h2>
        <ul className={styles.list}>
          {overview.days.map((day) => (
            <li key={day.day}>
              <details className={styles.row} data-state={day.state} data-today={day.today}>
                <summary>
                  <span className={styles.rowTitle}>
                    {formatWeekday(day.day)}
                    <span className={styles.hint}>
                      {formatDay(day.day)}
                      {day.today ? " · Bugün" : ""}
                    </span>
                  </span>
                  <span className={styles.rowMeta}>
                    <span>{DAY_STATE_LABELS[day.state]}</span>
                    <strong>{day.lp} LP</strong>
                  </span>
                </summary>
                {day.entries.length === 0 ? (
                  <p className={styles.hint}>Bu gün için puan hareketi yok.</p>
                ) : (
                  <ul className={styles.detail}>
                    {day.entries.map((entry) => (
                      <li key={`${entry.slot}-${entry.occurredAt}`}>
                        {entryLabel(entry)}: +{entry.lp} LP
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.block} aria-labelledby="lig-kurallar">
        <h2 id="lig-kurallar" className={styles.heading}>
          Ligler nasıl çalışır?
        </h2>
        <p className={styles.hint}>
          Lig puanı her pazartesi sıfırlanır. Yükselme koşullarının ikisini de sağlarsan bir lig
          çıkarsın; koruma eşiğinin altında kalırsan bir lig düşersin. Günde en fazla 10 LP
          kazanılır.
        </p>
        <ol className={styles.list}>
          {overview.tiers.map((tier) => (
            <li key={tier.key}>
              <details className={styles.row} data-state={tier.state}>
                <summary>
                  <span className={styles.rowTitle}>
                    <span className={styles.icon}>
                      <LeagueIcon league={tier.key} size={20} />
                    </span>
                    {tier.name}
                  </span>
                  <span className={styles.rowMeta}>
                    {tier.state === "current"
                      ? "Şu an buradasın"
                      : tier.state === "reached"
                        ? "Daha önce ulaştın"
                        : "Henüz açılmadı"}
                  </span>
                </summary>
                <p className={styles.hint}>
                  {tier.keepLp > 0
                    ? `Koruma: haftada ${tier.keepLp} LP.`
                    : "Bu ligden düşüş yoktur."}{" "}
                  {tier.promoteLp === null
                    ? "En üst lig. 60 LP ve 6 aktif günle Zirve haftası kazanılır."
                    : `Yükselme: ${tier.promoteLp} LP ve ${tier.promoteDays} farklı aktif gün.`}
                </p>
              </details>
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.block} aria-labelledby="lig-gecmis">
        <h2 id="lig-gecmis" className={styles.heading}>
          {all ? "Tüm haftalar" : "Son dört hafta"}
        </h2>
        {weeks.length === 0 ? (
          <p className={styles.hint}>İlk haftan sürüyor. Sonuç pazartesi burada görünür.</p>
        ) : (
          <ul className={styles.list}>
            {weeks.map((week) => (
              <li key={week.weekStart} className={styles.row}>
                <span className={styles.rowTitle}>
                  {formatRange(week.weekStart, week.weekEnd)}
                  <span className={styles.hint}>
                    {week.before}
                    {week.before === week.after ? "" : ` → ${week.after}`} · {week.lp} LP ·{" "}
                    {week.activeDays} aktif gün
                    {week.peak ? " · Zirve haftası" : ""}
                    {week.corrected ? " · Düzeltildi" : ""}
                  </span>
                  <span className={styles.hint}>
                    Eşikler: koruma {week.keepLp} LP
                    {week.promoteLp === null
                      ? ""
                      : `, yükselme ${week.promoteLp} LP ve ${week.promoteDays} gün`}
                  </span>
                </span>
                <span className={styles.rowMeta}>{OUTCOME_LABELS[week.outcome]}</span>
              </li>
            ))}
          </ul>
        )}
        {!all && overview.history.length > 4 ? (
          <Link href="/hesap/ligim?gecmis=tum" className={styles.link} replace>
            Tüm geçmiş
          </Link>
        ) : null}
      </section>
    </>
  );
}

function TaskSection({
  overview,
  points,
}: {
  overview: LeagueOverview;
  points: MpOverview | null;
}) {
  // Verilemeyecek miktar vaat edilmez: gunluk/aylik tavana kalan kadar.
  const left = points?.earning
    ? Math.min(points.today.cap - points.today.used, points.month.cap - points.month.used)
    : 0;
  const mpFor = (key: string) => {
    const daily = points?.daily.find((item) => item.key === key);
    return daily && !daily.done && left > 0 ? Math.min(daily.mp, left) : 0;
  };
  const compareMp = mpFor("compare");
  const copy = {
    research_1: { title: "İlk ürününü araştır", href: "/", cta: "Ürün ara" },
    research_2: { title: "İlkinden farklı bir ürün daha araştır", href: "/", cta: "Ürün ara" },
    action: {
      title: "Bugün araştırdığın bir ürünü kaydet, alarm kur ya da karşılaştır",
      href: "/kaydettiklerim",
      cta: "Kaydettiklerini gör",
    },
  } as const;
  return (
    <section className={styles.block} aria-labelledby="lig-gorevler">
      <h2 id="lig-gorevler" className={styles.heading}>
        Bugün
      </h2>
      <p className={styles.hint}>
        Görevler kendiliğinden işlenir. Ürün kartı çıkmayan arama puan getirmez.
      </p>
      <ul className={styles.list}>
        {overview.tasks.map((task) => (
          <li key={task.slot} className={styles.row} data-state={task.done ? "active" : "open"}>
            <span className={styles.rowTitle}>
              {copy[task.slot].title}
              <span className={styles.hint}>
                +{task.lp} LP
                {mpFor(task.slot) > 0 ? ` · +${mpFor(task.slot)} MP` : ""} ·{" "}
                {task.done ? "Tamamlandı" : "Bugün gece yarısına kadar"}
              </span>
            </span>
            {task.done ? (
              <span className={styles.rowMeta}>✓</span>
            ) : (
              <Link href={copy[task.slot].href} className={styles.cta}>
                {copy[task.slot].cta}
              </Link>
            )}
          </li>
        ))}
        {compareMp > 0 ? (
          <li className={styles.row} data-state="open">
            <span className={styles.rowTitle}>
              İki ürünü karşılaştır
              <span className={styles.hint}>+{compareMp} MP · Bugün gece yarısına kadar</span>
            </span>
            <Link href="/" className={styles.cta}>
              Ürün ara
            </Link>
          </li>
        ) : null}
      </ul>
      {overview.status.note ? <p className={styles.status}>{overview.status.note}</p> : null}
    </section>
  );
}

function BadgeSection({ overview }: { overview: LeagueOverview }) {
  const opened = overview.tiers.filter((tier) => tier.reachedAt !== null).length;
  return (
    <section className={styles.block} aria-labelledby="lig-basarim">
      <h2 id="lig-basarim" className={styles.heading}>
        Lig rozetleri: {opened} / {overview.tiers.length}
      </h2>
      <dl className={styles.stats}>
        <div>
          <dt>En yüksek ligim</dt>
          <dd>{overview.best.name}</dd>
        </div>
        <div>
          <dt>Şu anki ligim</dt>
          <dd>{overview.league.name}</dd>
        </div>
        <div>
          <dt>Toplam aktif gün</dt>
          <dd>{overview.totals.activeDays}</dd>
        </div>
        <div>
          <dt>Tamamlanan araştırma</dt>
          <dd>{overview.totals.researches}</dd>
        </div>
        {overview.peakWeeks > 0 ? (
          <div>
            <dt>Zirve haftası</dt>
            <dd>{overview.peakWeeks}</dd>
          </div>
        ) : null}
      </dl>
      <ul className={styles.badges}>
        {overview.tiers.map((tier) => (
          <li key={tier.key} data-locked={tier.reachedAt === null}>
            <span className={styles.icon}>
              <LeagueIcon league={tier.key} size={28} />
            </span>
            <strong>{tier.name}</strong>
            <span className={styles.hint}>
              {tier.reachedAt ? formatMoment(tier.reachedAt) : "Kilitli"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function EntrySection({ overview }: { overview: LeagueOverview }) {
  return (
    <section className={styles.block} aria-labelledby="lig-puanlar">
      <h2 id="lig-puanlar" className={styles.heading}>
        Lig puanı hareketleri
      </h2>
      {overview.entries.length === 0 ? (
        <p className={styles.hint}>
          Henüz puan hareketin yok.{" "}
          <Link href="/" className={styles.link}>
            İlk araştırmanı yap
          </Link>
        </p>
      ) : (
        <ul className={styles.list}>
          {overview.entries.map((entry) => (
            <li key={`${entry.slot}-${entry.occurredAt}`} className={styles.row}>
              <span className={styles.rowTitle}>
                {entryLabel(entry)}
                <span className={styles.hint}>{formatMoment(entry.occurredAt)}</span>
              </span>
              <span className={styles.rowMeta}>
                <strong>+{entry.lp} LP</strong>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
