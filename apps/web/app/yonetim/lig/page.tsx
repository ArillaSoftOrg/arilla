import { getLeagueAdminReport } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import type { Metadata } from "next";
import Link from "next/link";
import { requireCapability } from "../../lib/dal.ts";
import admin from "../admin.module.css";
import { EmptyPanel, PageHeader, Panel } from "../admin-ui.tsx";
import { formatDateTime } from "../format.ts";
import { awardFeedbackAction, blockInviteAction, decideReportAction } from "./actions.ts";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Lig ve ManiPuan", robots: { index: false } };

const LEAGUES = ["İlk Adım", "Meraklı", "Araştırmacı", "Kaşif", "Uzman", "Usta Kaşif", "Efsane"];
const OUTCOMES: Record<string, string> = {
  promoted: "Yükselen",
  held: "Koruyan",
  demoted: "Düşen",
  exempt: "Muaf",
};
const REPORTS: Record<string, string> = { match: "Eşleşme", price: "Fiyat", link: "Bağlantı" };

export default async function LeagueAdminPage() {
  const { actor } = await requireCapability("league.manage");
  const report = await getLeagueAdminReport(getDatabase(), actor);
  const figures: [string, string | number][] = [
    ["Üye", report.members],
    ["Bu haftaki aktif gün", report.activeDays],
    ["Verilen MP", report.granted],
    ["Geri alınan MP", report.reversed],
    ["Bekleyen MP", report.pending],
    ["Ayrılan MP", report.reserved],
    ["Harcanan MP", report.spent],
    ["Kullanılabilir MP", report.balance],
    ["Nominal karşılık (ödeme gideri değil)", `${report.nominalTry} TL`],
    ["Reddedilen ya da tekrar bildirim", report.rejectedReports],
    ["İncelemedeki iade", report.refundsInReview],
  ];
  return (
    <div className={admin.page}>
      <PageHeader title="Lig ve ManiPuan" description="Rapor ve onay bekleyen katkılar." />

      <Panel id="lig-ozet" title="Özet">
        <dl className={styles.figures}>
          {figures.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      <Panel id="lig-dagilim" title="Lig dağılımı">
        {report.leagues.length === 0 && report.outcomes.length === 0 ? (
          <EmptyPanel title="Henüz lig dağılımı yok" />
        ) : null}
        <ul className={styles.list}>
          {report.leagues.map((row) => (
            <li key={row.league}>
              {LEAGUES[row.league]}: {row.count}
            </li>
          ))}
          {report.outcomes.map((row) => (
            <li key={row.outcome}>
              Geçen hafta {OUTCOMES[row.outcome] ?? row.outcome}: {row.count}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel id="lig-bildirim" title={`Sorun bildirimleri (${report.reports.length})`}>
        {report.reports.length === 0 ? <EmptyPanel title="Bekleyen bildirim yok" /> : null}
        <ul className={styles.list}>
          {report.reports.map((row) => (
            <li key={row.id} className={styles.row}>
              <span>
                {REPORTS[row.kind] ?? row.kind} ·{" "}
                <Link href={`/urun/${row.slug}`}>{row.title}</Link> · hesap {row.userId} ·{" "}
                {formatDateTime(new Date(row.createdAt))}
              </span>
              <form action={decideReportAction} className={styles.actions}>
                <input type="hidden" name="id" value={row.id} />
                <button type="submit" name="karar" value="onayla">
                  Onayla
                </button>
                <button type="submit" name="karar" value="reddet">
                  Reddet
                </button>
              </form>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel id="lig-geri-bildirim" title="Puan verilebilecek geri bildirimler">
        {report.feedbacks.length === 0 ? (
          <EmptyPanel title="Puan verilebilecek geri bildirim yok" />
        ) : null}
        <ul className={styles.list}>
          {report.feedbacks.map((row) => (
            <li key={row.id} className={styles.row}>
              <span>
                {row.title} · {row.category} · hesap {row.userId} ·{" "}
                {formatDateTime(new Date(row.createdAt))}
              </span>
              <form action={awardFeedbackAction} className={styles.actions}>
                <input type="hidden" name="id" value={row.id} />
                <button type="submit" name="tur" value="detailed">
                  Detaylı (10)
                </button>
                <button type="submit" name="tur" value="feature">
                  Kabul edilen öneri (20)
                </button>
                <button type="submit" name="tur" value="bug">
                  Doğrulanan hata (20)
                </button>
              </form>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel id="lig-davet" title="Davetler">
        {report.invites.length === 0 ? <EmptyPanel title="Davet yok" /> : null}
        <ul className={styles.list}>
          {report.invites.map((row) => (
            <li key={row.id} className={styles.row}>
              <span>
                Davet eden {row.inviterUserId} · davetli {row.inviteeUserId} · {row.earned} MP
                {row.status === "review" ? " · incelemede" : ""}
                {row.status === "cancelled" ? " · iptal" : ""}
              </span>
              <form action={blockInviteAction} className={styles.actions}>
                <input type="hidden" name="id" value={row.id} />
                <input name="gerekce" required minLength={3} maxLength={300} aria-label="Gerekçe" />
                <button type="submit" name="durum" value="review">
                  İncelemeye al
                </button>
                <button type="submit" name="durum" value="cancelled">
                  İptal et
                </button>
              </form>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
