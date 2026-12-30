import { getTrendShowcase, SHOWCASE_CARD_LIMIT, type ShowcaseMember } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCapability } from "../../../../lib/dal.ts";
import { ShowcaseSection } from "../../../../trendler/showcase-section.tsx";
import styles from "../../../admin.module.css";
import {
  DataTable,
  EmptyPanel,
  KeyValues,
  Notice,
  PageHeader,
  Panel,
  StatusBadge,
} from "../../../admin-ui.tsx";
import { positiveInt, trendStatusLabel } from "../../../format.ts";
import { SHOWCASE_PHASE, showcaseWindow } from "../phase.ts";
import {
  AddMemberDialog,
  ArchiveDialog,
  DescriptionDialog,
  MoveMemberDialog,
  PublishDialog,
  RemoveMemberDialog,
  ScheduleDialog,
  TitleDialog,
} from "../showcase-client.tsx";

const PATH = "/yonetim/trendler";

/** Vitrin ayrıntısı (karar 0358): metin, yayın, tarih, koleksiyonlar ve yayın öncesi önizleme. */
export default async function TrendShowcasePage({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireCapability("trends.manage");
  const id = positiveInt((await params).id);
  if (!id) notFound();
  const found = await getTrendShowcase(getDatabase(), actor, id);
  if (!found) notFound();
  const { showcase, preview } = found;
  const archived = showcase.phase === "archived";
  const ids = showcase.members.map((m) => m.trendId);
  return (
    <div className={styles.page}>
      <PageHeader
        title={showcase.label}
        description={showcase.description ?? "Açıklama yok."}
        actions={<Link href={`${PATH}/vitrinler`}>Vitrinlere dön</Link>}
      />
      <Panel
        id="yayin"
        title="Yayın"
        actions={
          <span className={styles.row}>
            <TitleDialog termId={showcase.id} label={showcase.label} />
            <DescriptionDialog termId={showcase.id} description={showcase.description} />
            {archived ? null : (
              <>
                <ScheduleDialog
                  termId={showcase.id}
                  firstDay={showcase.firstDay}
                  lastDay={showcase.lastDay}
                />
                <PublishDialog termId={showcase.id} published={showcase.published} />
              </>
            )}
            <ArchiveDialog termId={showcase.id} archived={archived} />
          </span>
        }
      >
        <KeyValues
          items={[
            [
              "Durum",
              <StatusBadge key="durum" tone={SHOWCASE_PHASE[showcase.phase].tone}>
                {SHOWCASE_PHASE[showcase.phase].label}
              </StatusBadge>,
            ],
            ["Tarih", showcaseWindow(showcase.firstDay, showcase.lastDay)],
            ["Sayfada", showcase.shown ? "Görünüyor" : "Görünmüyor"],
            ["Adres", `/trendler#trend-tema-${showcase.slug}`],
          ]}
        />
      </Panel>
      {showcase.isVisible ? null : (
        <Notice tone="warning" title="Tema gizli">
          Gizli temanın vitrini gösterilmez ve temaya koleksiyon eklenemez.{" "}
          <Link href={`${PATH}/terimler`}>Kategori ve temalar</Link> sayfasından göster.
        </Notice>
      )}
      <Panel
        id="koleksiyonlar"
        title="Koleksiyonlar"
        description={`Sayfada ilk ${SHOWCASE_CARD_LIMIT} yayındaki koleksiyon gösterilir. Sıra verilmemişse, sayfada daha yukarıda görünenler arkaya alınır.`}
        actions={
          archived ? undefined : (
            <AddMemberDialog termId={showcase.id} candidates={showcase.candidates} />
          )
        }
        flush={showcase.members.length > 0}
      >
        <DataTable<ShowcaseMember>
          rows={showcase.members}
          rowKey={(row) => row.trendId}
          stack
          empty={<EmptyPanel title="Koleksiyon yok" />}
          columns={[
            {
              key: "title",
              header: "Koleksiyon",
              cell: (row) => <Link href={`${PATH}/${row.trendId}`}>{row.title}</Link>,
            },
            {
              key: "status",
              header: "Durum",
              cell: (row) => (
                <span className={styles.list}>
                  <span>{trendStatusLabel(row.status)}</span>
                  {row.listed ? null : <span className={styles.meta}>Sayfada gösterilmez</span>}
                </span>
              ),
            },
            {
              key: "actions",
              header: "İşlem",
              cell: (row) =>
                archived ? null : (
                  <span className={styles.row}>
                    <MoveMemberDialog
                      termId={showcase.id}
                      ids={ids}
                      index={ids.indexOf(row.trendId)}
                      step={-1}
                    />
                    <MoveMemberDialog
                      termId={showcase.id}
                      ids={ids}
                      index={ids.indexOf(row.trendId)}
                      step={1}
                    />
                    <RemoveMemberDialog
                      termId={showcase.id}
                      trendId={row.trendId}
                      title={row.title}
                    />
                  </span>
                ),
            },
          ]}
        />
      </Panel>
      <Panel id="onizleme" title="Önizleme">
        {preview.length > 0 ? (
          <ShowcaseSection
            showcase={{
              key: showcase.slug,
              label: showcase.label,
              description: showcase.description,
              trends: preview.slice(0, SHOWCASE_CARD_LIMIT),
            }}
            labels={{}}
          />
        ) : (
          <EmptyPanel title="Gösterilecek koleksiyon yok; vitrin sayfada çizilmez." />
        )}
      </Panel>
    </div>
  );
}
