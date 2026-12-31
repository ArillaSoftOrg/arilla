import { Ionicons } from "@expo/vector-icons";
import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { T } from "./base";
import { useTheme } from "./theme";

/**
 * Kullanıcı bir bölümü açtığında sohbet en alta atlamasın (web'de okunan yer korunur): açan
 * bileşen işaretler, sohbet ekranı bir sonraki boy değişiminde kaydırmaz.
 */
export const keepScroll = { next: false };

/** Web'deki kapalı `<details>` satırı: başlık ve ok; dokununca açılır. */
export function Disclosure({ summary, children }: { summary: string; children: ReactNode }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          keepScroll.next = true;
          setOpen(!open);
        }}
        style={styles.summary}
      >
        <Ionicons
          name={open ? "chevron-down" : "chevron-forward"}
          size={16}
          color={colors.inkMuted}
        />
        <T variant="small" tone="secondary">
          {summary}
        </T>
      </Pressable>
      {open ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
  body: { gap: 10, paddingLeft: 22 },
});
