/** Yalnız ManiCepte'nin gerçekten gönderdiği iletiler: pazarlama e-postası ve ürün alarmları. */
import type { MobileSettings } from "@contract";
import { StyleSheet, View } from "react-native";
import { api, errorText } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { T } from "../../ui/base";
import { showDialog } from "../../ui/dialog";
import { IconButton } from "../../ui/header";
import { Section } from "../../ui/rows";
import { ConsentSwitch, WithSettings } from "../../ui/settings";

export default function Notifications() {
  const { me } = useAuth();
  const hasEmail = Boolean(me?.user.email);

  function confirmRemove(alert: MobileSettings["alerts"][number], reload: () => Promise<void>) {
    showDialog("Alarm kapatılsın mı?", alert.title, [
      { text: "Vazgeç" },
      {
        text: "Alarmı kapat",
        destructive: true,
        onPress: () =>
          void api(`me/alerts/${alert.id}`, { method: "DELETE" })
            .then(reload)
            .catch((error) => showDialog("Kapatılamadı", errorText(error))),
      },
    ]);
  }

  return (
    <WithSettings>
      {(settings, reload) => (
        <>
          <Section title="E-posta">
            <ConsentSwitch
              kind="marketingEmail"
              settings={settings}
              reload={reload}
              icon="mail-outline"
              label="Haberler ve fırsatlar"
              hint={
                hasEmail
                  ? "Ürün güncellemeleri, yeni özellikler, kampanya ve fırsatlar"
                  : "Hesabında e-posta adresi yok"
              }
              disabled={!hasEmail && !settings.consents.marketingEmail}
            />
          </Section>
          <Section title="Fiyat ve stok alarmları">
            {settings.alerts.length === 0 ? (
              <T tone="muted" style={styles.empty}>
                Etkin alarmın yok.
              </T>
            ) : (
              settings.alerts.map((alert) => (
                <View key={alert.id} style={styles.alert}>
                  <View style={styles.texts}>
                    <T numberOfLines={1}>{alert.title}</T>
                    <T variant="small" tone="muted">
                      {alert.detail}
                    </T>
                  </View>
                  <IconButton
                    icon="notifications-off-outline"
                    label={`Alarmı kapat: ${alert.title}`}
                    onPress={() => confirmRemove(alert, reload)}
                  />
                </View>
              ))
            )}
          </Section>
        </>
      )}
    </WithSettings>
  );
}

const styles = StyleSheet.create({
  empty: { paddingHorizontal: 20, paddingVertical: 8 },
  alert: { flexDirection: "row", alignItems: "center", paddingLeft: 20, paddingRight: 8 },
  texts: { flex: 1 },
});
