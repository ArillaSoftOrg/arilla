/** Kişisel Zekâ: yalnız sunucuda karşılığı olan kişiselleştirme (karar 0350). */
import { StyleSheet, View } from "react-native";
import { api, errorText } from "../../lib/api";
import { T } from "../../ui/base";
import { showDialog } from "../../ui/dialog";
import { Row, Section } from "../../ui/rows";
import { ConsentSwitch, WithSettings } from "../../ui/settings";
import { useTheme } from "../../ui/theme";

export default function Personal() {
  const { colors } = useTheme();

  function confirmClear(reload: () => Promise<void>) {
    showDialog(
      "Baktığın ürünler silinsin mi?",
      "Bu ürünler artık önerilerini etkilemez. Sohbetlerin ve kaydettiklerin silinmez.",
      [
        { text: "Vazgeç" },
        {
          text: "Sil",
          destructive: true,
          onPress: () =>
            void api("me/history", { method: "DELETE" })
              .then(reload)
              .catch((error) => showDialog("Silinemedi", errorText(error))),
        },
      ],
    );
  }

  return (
    <WithSettings>
      {(settings, reload) => (
        <>
          <Section title="Öneriler">
            <ConsentSwitch
              kind="personalization"
              settings={settings}
              reload={reload}
              icon="sparkles-outline"
              label="Kişiselleştirilmiş öneriler"
              hint="Baktığın ürünler Keşfet'teki önerilerini, aramaların Kütüphane'ni oluşturur"
            />
          </Section>
          {settings.consents.personalization ? (
            <Section title="İlgi alanların">
              {settings.interests.length === 0 ? (
                <T tone="muted" style={styles.pad}>
                  Ürünlere baktıkça burada oluşur.
                </T>
              ) : (
                <View style={[styles.pad, styles.tags]}>
                  {settings.interests.map((name) => (
                    <View key={name} style={[styles.tag, { backgroundColor: colors.surfaceHover }]}>
                      <T variant="small">{name}</T>
                    </View>
                  ))}
                </View>
              )}
            </Section>
          ) : null}
          <Section>
            <Row
              icon="trash-outline"
              label="Baktığım ürünleri sil"
              destructive
              trailing="none"
              onPress={() => confirmClear(reload)}
            />
          </Section>
        </>
      )}
    </WithSettings>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: 20, paddingVertical: 8 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tag: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
});
