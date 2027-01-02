import type { EmailSettings } from "@arilla/core";
import styles from "../admin.module.css";
import { KeyValues, Panel, StatusBadge } from "../admin-ui.tsx";
import { formatDateOrDash } from "../format.ts";
import { saveEmailSettingsAction } from "./actions.ts";

/** Dört gönderim anahtarı tek formda kaydedilir: eylem dördünü birlikte yazar (karar 0222). */
interface SwitchProps {
  name: string;
  checked: boolean;
  label: string;
  hint: string;
}

function SwitchRow({ name, checked, label, hint }: SwitchProps) {
  return (
    <label className={styles.switchRow}>
      <input type="checkbox" name={name} defaultChecked={checked} />
      <span className={styles.switchText}>
        <span>{label}</span>
        <span className={styles.meta}>{hint}</span>
      </span>
    </label>
  );
}

export function SettingsSection({
  settings,
  updatedAt,
}: {
  settings: EmailSettings;
  updatedAt: Date | null;
}) {
  return (
    <>
      <form action={saveEmailSettingsAction} className={styles.formGrid}>
        <input type="hidden" name="form" value="email-settings" />
        <Panel
          id="ekip"
          title="Ekibe bildirim"
          description="Yeni iletişim mesajı ya da geri bildirim geldiğinde yönetici adresine kısa bir bildirim gider."
        >
          <SwitchRow
            name="teamNotifications"
            checked={settings.teamNotifications}
            label="Yeni mesaj ve geri bildirimde ekibe e-posta gönder"
            hint="Bildirimde gönderenin e-postası ve mesaj metni yer almaz: yalnızca konu, başlık ve gelen kutusu bağlantısı. Mesajı gelen kutusunda okursun."
          />
        </Panel>

        <Panel
          id="ziyaretci"
          title="Ziyaretçiye onay"
          description="Formu dolduran ve e-posta adresi bırakan kişiye “mesajını aldık” e-postası gider."
        >
          <SwitchRow
            name="visitorConfirmations"
            checked={settings.visitorConfirmations}
            label="Formu gönderen kişiye onay e-postası gönder"
            hint="Metin sabittir; kişinin yazdığı hiçbir şey e-postada tekrarlanmaz. Reklam içermez."
          />
        </Panel>

        <Panel
          id="mevcut"
          title="Mevcut e-postalar"
          description="Zaten çalışan e-postalar. Kapatınca gönderim durur, açınca kaldığı yerden sürer."
        >
          <SwitchRow
            name="priceAlerts"
            checked={settings.priceAlerts}
            label="Fiyat ve stok alarmı e-postaları"
            hint="Kapalıyken alarmlar tetiklenmez ve tüketilmez; açılınca koşulları hâlâ sağlıyorsa gönderilir."
          />
          <SwitchRow
            name="marketingEmails"
            checked={settings.marketingEmails}
            label="Pazarlama kampanyalarının toplu gönderimi"
            hint="Ek bir kapatma düğmesidir. Gönderim kapısını, üretim bayrağını ve kullanıcı izinlerini açmaz; bunlar aynen geçerlidir."
          />
          <p className={styles.muted}>
            Giriş, doğrulama ve şifre e-postaları{" "}
            <StatusBadge tone="neutral">Her zaman açık</StatusBadge> — kapatılırsa kullanıcılar
            hesaplarına giremez.
          </p>
        </Panel>

        <div>
          <button type="submit">Kaydet</button>
          <p className={styles.meta}>Son değişiklik: {formatDateOrDash(updatedAt)}</p>
        </div>
      </form>

      <Panel id="sunucu" title="Sunucu ayarları" description="Panelden değiştirilmez.">
        <KeyValues
          items={[
            ["Gönderim servisi (SMTP)", "Ortam değişkeni"],
            ["Gönderen ve yanıt adresi", "Ortam değişkeni"],
            ["Pazarlama gönderen adresi", "Ortam değişkeni"],
            ["Üretimde toplu gönderim kilidi", "Ortam değişkeni"],
            ["Ekip bildirim adresi", "Ortam değişkeni"],
            ["Alarm ve kampanya sıklığı", "Zamanlanmış görev, 15 dakikada bir"],
          ]}
        />
      </Panel>
    </>
  );
}
