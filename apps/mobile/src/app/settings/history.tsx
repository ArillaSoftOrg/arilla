import { router } from "expo-router";
import { StyleSheet } from "react-native";
import { api, errorText } from "../../lib/api";
import { T } from "../../ui/base";
import { showDialog } from "../../ui/dialog";
import { Row, Section } from "../../ui/rows";
import { SettingsPage } from "../../ui/settings";

export default function ChatHistory() {
  function confirm() {
    showDialog(
      "Bütün sohbetler silinsin mi?",
      "Web'deki sohbetlerin de silinir. Bu işlem geri alınamaz.",
      [
        { text: "Vazgeç" },
        {
          text: "Hepsini sil",
          destructive: true,
          onPress: () =>
            void api("chats", { method: "DELETE" })
              .then(() => {
                router.dismissTo("/");
                showDialog("Sohbetlerin silindi");
              })
              .catch((error) => showDialog("Silinemedi", errorText(error))),
        },
      ],
    );
  }
  return (
    <SettingsPage>
      <T tone="muted" style={styles.text}>
        Sohbetler son kullanımdan itibaren en fazla 90 gün saklanır. Tek bir sohbeti silmek için
        menüde üzerine uzun bas.
      </T>
      <Section>
        <Row
          icon="trash-outline"
          label="Tüm sohbetleri sil"
          destructive
          trailing="none"
          onPress={confirm}
        />
      </Section>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({ text: { paddingHorizontal: 20 } });
