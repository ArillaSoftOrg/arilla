import type { EmailChannelStatus, EmailSettings } from "@arilla/core";
import styles from "../admin.module.css";
import { Notice, StatusBadge } from "../admin-ui.tsx";

/** Gönderim servisinin durumu. Değer göstermez; yalnız tanımlı olup olmadığını söyler. */
export function ChannelNotices({
  channel,
  settings,
}: {
  channel: EmailChannelStatus;
  settings: EmailSettings;
}) {
  return (
    <>
      {!channel.smtpConfigured || !channel.fromConfigured ? (
        <Notice tone="warning" title="E-posta servisi yapılandırılmamış">
          SMTP bağlantısı ya da gönderen adresi tanımlı değil; hiçbir e-posta gönderilemez. Ayarlar
          kaydedilir ama etkisi olmaz. Değişkenler dağıtım ortamından ayarlanır.
        </Notice>
      ) : (
        <p className={styles.muted}>
          <StatusBadge tone="success">Servis hazır</StatusBadge> E-posta servisi tanımlı. Seçili
          e-postalar, kaydettiğin anda gönderilmeye başlar.
        </p>
      )}
      {settings.teamNotifications && !channel.notifyConfigured ? (
        <Notice
          tone="warning"
          title={
            channel.notifyDefined ? "Ekip bildirim adresi geçersiz" : "Ekip bildirim adresi yok"
          }
        >
          {channel.notifyDefined
            ? "Ekibe bildirim açık ama ADMIN_NOTIFY_EMAIL geçerli bir e-posta adresi değil; bildirim gitmez."
            : "Ekibe bildirim açık ama ADMIN_NOTIFY_EMAIL tanımlı değil; bildirim gitmez."}{" "}
          Adres dağıtım ortamında (web servisinin ortam dosyası) ayarlanır ve servis yeniden
          başlatılınca geçerli olur. Gelen kayıtlar bu sırada da gelen kutusunda görünür.
        </Notice>
      ) : null}
      {settings.teamNotifications && channel.notifyConfigured ? (
        <p className={styles.muted}>Ekip bildirimleri tanımlı ekip adresine gidiyor.</p>
      ) : null}
    </>
  );
}
