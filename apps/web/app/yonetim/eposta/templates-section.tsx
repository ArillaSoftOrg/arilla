import { buildEmailPreviews, type EmailPreviewGroup } from "@arilla/core";
import Link from "next/link";
import styles from "../admin.module.css";
import { Panel, Tabs } from "../admin-ui.tsx";

/** Önizleme e-posta göndermez ve veritabanına dokunmaz; sandbox'lı iframe içinde örnek veriyle çizilir. */
const GROUP_LABELS: Record<EmailPreviewGroup, string> = {
  team: "Ekibe bildirim",
  visitor: "Ziyaretçiye onay",
  alert: "Alarm",
  account: "Hesap (her zaman açık)",
};

const GROUP_ORDER: readonly EmailPreviewGroup[] = ["team", "visitor", "alert", "account"];

/** Önizleme görünümü: masaüstü (600 px), mobil (375 px) ya da düz metin sürümü. */
const VIEWS = [
  { key: "masaustu", label: "Masaüstü" },
  { key: "mobil", label: "Mobil" },
  { key: "metin", label: "Düz metin" },
] as const;
type PreviewView = (typeof VIEWS)[number]["key"];

function previewHref(key: string, view: PreviewView): string {
  const params = new URLSearchParams({ onizleme: key });
  if (view !== "masaustu") params.set("gorunum", view);
  return `/yonetim/eposta?${params.toString()}#onizleme`;
}

export function TemplatesSection({ preview, viewKey }: { preview?: string; viewKey?: string }) {
  const previews = buildEmailPreviews();
  const current = previews.find((item) => item.key === preview) ?? previews[0];
  const view: PreviewView = VIEWS.some((item) => item.key === viewKey)
    ? (viewKey as PreviewView)
    : "masaustu";

  return (
    <Panel
      id="onizleme"
      title="E-posta önizleme"
      description="Gönderilebilecek e-postaların örnek verili görünümü. Buradan e-posta gönderilmez."
    >
      <div className={styles.previewLayout}>
        <nav aria-label="Önizlenecek e-posta" className={styles.previewNav}>
          {GROUP_ORDER.map((group) => {
            const items = previews.filter((preview) => preview.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group} className={styles.previewGroup}>
                <p className={styles.previewGroupTitle}>{GROUP_LABELS[group]}</p>
                <ul className={styles.previewList}>
                  {items.map((preview) => {
                    const active = preview.key === current?.key;
                    return (
                      <li key={preview.key}>
                        <Link
                          href={previewHref(preview.key, view)}
                          className={active ? styles.previewLinkActive : styles.previewLink}
                          aria-current={active ? "page" : undefined}
                        >
                          {preview.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        {current ? (
          <div className={styles.previewPane}>
            <dl className={styles.previewEnvelope}>
              <div>
                <dt>Konu</dt>
                <dd>{current.mail.subject}</dd>
              </div>
              <div>
                <dt>Alıcı</dt>
                <dd>
                  {current.group === "team"
                    ? "Ekip adresi (ADMIN_NOTIFY_EMAIL)"
                    : current.group === "visitor"
                      ? "Formda adres bırakan ziyaretçi"
                      : "Hesap sahibi"}
                </dd>
              </div>
            </dl>
            <Tabs
              label="Önizleme görünümü"
              items={VIEWS.map((item) => ({
                href: previewHref(current.key, item.key),
                label: item.label,
                active: item.key === view,
              }))}
            />
            {view === "metin" ? (
              <pre className={styles.previewText}>{current.mail.text}</pre>
            ) : (
              <div className={styles.previewStage}>
                <iframe
                  title={`E-posta önizlemesi: ${current.label}`}
                  className={view === "mobil" ? styles.previewFrameMobile : styles.previewFrame}
                  // Betik, form ve gezinme kapalı: içerik core'da kaçırılmış, örnek veriyle üretilmiş.
                  sandbox=""
                  srcDoc={current.mail.html}
                />
              </div>
            )}
            <p className={styles.meta}>
              Koyu mod, cihazın ya da e-posta uygulamasının tercihine göre otomatik uygulanır.
            </p>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
