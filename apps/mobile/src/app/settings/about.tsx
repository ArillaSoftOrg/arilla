import Constants from "expo-constants";
import { Image } from "expo-image";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";
import { T } from "../../ui/base";
import { Row, Section } from "../../ui/rows";
import { openWeb, SettingsPage } from "../../ui/settings";

export default function About() {
  return (
    <SettingsPage>
      <View style={styles.brand}>
        <Image
          source={require("../../../assets/mark.png")}
          style={styles.mark}
          accessible={false}
        />
        <T variant="heading">ManiCepte</T>
        <T variant="small" tone="muted">
          Sürüm {Constants.expoConfig?.version}
        </T>
      </View>
      <Section>
        <Row
          icon="information-circle-outline"
          label="Hakkımızda"
          trailing="external"
          onPress={() => openWeb("/hakkinda")}
        />
        <Row
          icon="bulb-outline"
          label="Nasıl çalışır"
          trailing="external"
          onPress={() => openWeb("/nasil-calisir")}
        />
        <Row
          icon="business-outline"
          label="Şirket bilgileri"
          trailing="external"
          onPress={() => openWeb("/sirket-bilgileri")}
        />
        <Row
          icon="document-text-outline"
          label="Açık kaynak lisansları"
          onPress={() => router.push("/settings/licenses")}
        />
      </Section>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  brand: { alignItems: "center", gap: 6, paddingVertical: 12 },
  mark: { width: 64, height: 64, marginBottom: 4 },
});
