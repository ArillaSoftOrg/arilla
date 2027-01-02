import { buildEmailPreviews, type EmailSettings } from "@arilla/core";
import Link from "next/link";
import styles from "../admin.module.css";
import { KeyValues, Panel, StatusBadge } from "../admin-ui.tsx";
import layout from "../kampanyalar/campaigns.module.css";
import { AUTOMATIONS, type Automation } from "./automations.ts";

const GROUPS = ["Hesap", "Alarm", "Form"] as const;

function State({ item, settings }: { item: Automation; settings: EmailSettings }) {
  if (item.control === "unused") return <StatusBadge tone="neutral">Kullanılmıyor</StatusBadge>;
  if (item.control === "always") return <StatusBadge tone="info">Her zaman açık</StatusBadge>;
  return settings[item.control] ? (
    <StatusBadge tone="success">Açık</StatusBadge>
  ) : (
    <StatusBadge tone="neutral">Kapalı</StatusBadge>
  );
}

export function AutomationsSection({
  settings,
  selected,
}: {
  settings: EmailSettings;
  selected?: string;
}) {
  const current = AUTOMATIONS.find((item) => item.id === selected) ?? AUTOMATIONS[0];
  const labels = new Map(buildEmailPreviews().map((item) => [item.key, item.label]));
  if (!current) return null;

  return (
    <div className={layout.master}>
      <Panel id="otomasyonlar" title="Otomatik e-postalar">
        <nav aria-label="Otomatik e-postalar" className={styles.previewNav}>
          {GROUPS.map((group) => (
            <div key={group} className={styles.previewGroup}>
              <p className={styles.previewGroupTitle}>{group}</p>
              <ul className={styles.previewList}>
                {AUTOMATIONS.filter((item) => item.group === group).map((item) => (
                  <li key={item.id} className={layout.autoRow}>
                    <Link
                      href={`/yonetim/eposta?s=oto&id=${item.id}#otomasyon`}
                      className={
                        item.id === current.id ? styles.previewLinkActive : styles.previewLink
                      }
                      aria-current={item.id === current.id ? "page" : undefined}
                    >
                      {item.title}
                    </Link>
                    <State item={item} settings={settings} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </Panel>

      <Panel id="otomasyon" title={current.title} description={current.note}>
        <KeyValues
          items={[
            ["Ne olunca", current.trigger],
            ["Kime", current.recipient],
            ["Ne zaman", current.timing],
            ["Durum", <State key="durum" item={current} settings={settings} />],
            [
              "Nasıl yönetilir",
              current.control === "always" ? (
                "Kodda sabit; panelden kapatılmaz"
              ) : current.control === "unused" ? (
                "Panelde ayarı yok"
              ) : (
                <Link key="ayar" href="/yonetim/eposta?s=ayar">
                  Ayarlar bölümündeki anahtar
                </Link>
              ),
            ],
            [
              "Şablon",
              <span key="sablon" className={styles.row}>
                {current.templates.map((key) => (
                  <Link key={key} href={`/yonetim/eposta?onizleme=${key}#onizleme`}>
                    {labels.get(key) ?? key}
                  </Link>
                ))}
              </span>,
            ],
          ]}
        />
      </Panel>
    </div>
  );
}
