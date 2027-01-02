import { emailChannelStatus, getEmailSettingsForAdmin, listCampaigns } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { requireCapability } from "../../lib/dal.ts";
import styles from "../admin.module.css";
import { Notice, PageHeader } from "../admin-ui.tsx";
import { positiveInt } from "../format.ts";
import layout from "../kampanyalar/campaigns.module.css";
import { AutomationsSection } from "./automations-section.tsx";
import { HistorySection, OverviewSection } from "./campaign-sections.tsx";
import { ChannelNotices } from "./channel-notices.tsx";
import { type EmailSection, EmailTabs } from "./email-tabs.tsx";
import { SettingsSection } from "./settings-section.tsx";
import { TemplatesSection } from "./templates-section.tsx";

/**
 * E-posta yönetimi (karar 0222; Y4-E2). Bölüm adreste durur (`?s=`). Eski bağlantılar çalışır:
 * `?onizleme=` şablonları, kayıt sonrası `?ok=`/`?hata=` ayarları açar. Kampanya bölümleri
 * `marketing.manage` isteyen core sorgusuyla okunur.
 */
const OWN_SECTIONS = ["genel", "oto", "sablon", "gecmis", "ayar"] as const;

export default async function EmailPage({
  searchParams,
}: {
  searchParams: Promise<{
    s?: string;
    id?: string;
    sayfa?: string;
    ok?: string;
    hata?: string;
    onizleme?: string;
    gorunum?: string;
  }>;
}) {
  const { actor } = await requireCapability("email.manage");
  const params = await searchParams;
  const section: EmailSection =
    OWN_SECTIONS.find((id) => id === params.s) ??
    (params.onizleme ? "sablon" : params.ok || params.hata ? "ayar" : "genel");

  const db = getDatabase();
  const { settings, updatedAt } = await getEmailSettingsForAdmin(db, actor);
  const page = section === "gecmis" ? (positiveInt(params.sayfa) ?? 1) : 1;
  const campaigns =
    section === "genel" || section === "gecmis" ? await listCampaigns(db, actor, page) : null;

  return (
    <div className={styles.page}>
      <PageHeader
        title="E-posta yönetimi"
        description="Kampanyalar, otomatik e-postalar, şablonlar ve gönderim ayarları. Formlardan gelen kayıtlar her zaman gelen kutusunda görünür."
        actions={
          <Link href="/yonetim/kampanyalar/yeni" className={layout.cta}>
            Yeni kampanya
          </Link>
        }
      />
      <EmailTabs active={section} />

      {params.ok ? <Notice tone="success">Ayarlar kaydedildi.</Notice> : null}
      {params.hata ? <Notice tone="error">{params.hata}</Notice> : null}

      {section === "genel" || section === "ayar" ? (
        <ChannelNotices channel={emailChannelStatus()} settings={settings} />
      ) : null}

      {section === "genel" && campaigns ? (
        <OverviewSection settings={settings} recent={campaigns.rows} />
      ) : null}
      {section === "oto" ? <AutomationsSection settings={settings} selected={params.id} /> : null}
      {section === "sablon" ? (
        <TemplatesSection preview={params.onizleme} viewKey={params.gorunum} />
      ) : null}
      {section === "gecmis" && campaigns ? (
        <HistorySection rows={campaigns.rows} page={page} hasNext={campaigns.hasNext} />
      ) : null}
      {section === "ayar" ? <SettingsSection settings={settings} updatedAt={updatedAt} /> : null}
    </div>
  );
}
