import { StyleSheet, View } from "react-native";
import { Notice, T } from "../../ui/base";
import { Section } from "../../ui/rows";
import { WithSettings } from "../../ui/settings";
import { useTheme } from "../../ui/theme";

const WINDOWS = { hour: "Bu saat", day: "Bugün", week: "Bu hafta", month: "Bu ay" } as const;

const time = (iso: string) =>
  new Date(iso).toLocaleString("tr-TR", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });

export default function Usage() {
  const { colors } = useTheme();
  return (
    <WithSettings>
      {({ usage }, reload) =>
        usage ? (
          <Section title="Sohbet mesajları">
            {usage.map((row) => (
              <View key={row.window} style={styles.item} accessible>
                <View style={styles.line}>
                  <T>{WINDOWS[row.window]}</T>
                  <T variant="strong">{`${row.used} / ${row.limit}`}</T>
                </View>
                <View style={[styles.track, { backgroundColor: colors.surfaceHover }]}>
                  <View
                    style={[
                      styles.fill,
                      {
                        width: `${(row.used / row.limit) * 100}%`,
                        backgroundColor: row.used >= row.limit ? colors.alert : colors.actionBg,
                      },
                    ]}
                  />
                </View>
                <T variant="small" tone="muted">
                  Yenilenme: {time(row.resetsAt)}
                </T>
              </View>
            ))}
          </Section>
        ) : (
          <Notice
            title="Kullanım bilgisi okunamadı"
            action="Tekrar dene"
            onAction={() => void reload()}
          />
        )
      }
    </WithSettings>
  );
}

const styles = StyleSheet.create({
  item: { paddingHorizontal: 20, paddingVertical: 10, gap: 8 },
  line: { flexDirection: "row", justifyContent: "space-between" },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
});
