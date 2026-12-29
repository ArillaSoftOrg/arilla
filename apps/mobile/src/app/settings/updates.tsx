/** Sürüm durumu sunucunun bildirdiği en düşük sürüme bakar; mağaza sorgusu yoktur. */
import Constants from "expo-constants";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useAuth } from "../../lib/auth";
import { T } from "../../ui/base";
import { showDialog } from "../../ui/dialog";
import { Row, Section } from "../../ui/rows";
import { SettingsPage } from "../../ui/settings";

const NEWS = [
  "Sohbetler, Trendler ve Keşfet tek menüde",
  "Türkçe sesle yazma",
  "Sohbet arama, adlandırma ve silme",
  "Kullanım sınırları, bildirim ve kişiselleştirme ayarları",
] as const;

export default function Updates() {
  const { refresh } = useAuth();
  const [busy, setBusy] = useState(false);

  async function check() {
    setBusy(true);
    // Sürüm artık desteklenmiyorsa uygulama kendiliğinden güncelleme ekranına geçer.
    const reached = await refresh();
    setBusy(false);
    showDialog(
      reached ? "Sürümün destekleniyor" : "Denetlenemedi",
      reached ? undefined : "İnternet bağlantını kontrol edip tekrar dene.",
    );
  }

  return (
    <SettingsPage>
      <Section title="Sürüm">
        <Row
          icon="phone-portrait-outline"
          label="Yüklü sürüm"
          value={Constants.expoConfig?.version}
        />
        <Row
          icon="refresh-outline"
          label={busy ? "Denetleniyor…" : "Sürümü denetle"}
          trailing="none"
          onPress={busy ? undefined : () => void check()}
        />
      </Section>
      <Section title="Bu sürümde">
        <View style={styles.list}>
          {NEWS.map((item) => (
            <T key={item}>{`• ${item}`}</T>
          ))}
        </View>
      </Section>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({ list: { paddingHorizontal: 20, paddingTop: 6, gap: 8 } });
