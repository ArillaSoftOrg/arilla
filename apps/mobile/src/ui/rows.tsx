import { Ionicons } from "@expo/vector-icons";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { T } from "./base";
import { useTheme } from "./theme";

/** Ayar ve hesap ekranlarının gruplanmış satırları. */
export function Section({ title, children }: { title?: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.section}>
      {title ? (
        <T variant="small" tone="muted" accessibilityRole="header" style={styles.heading}>
          {title}
        </T>
      ) : null}
      <View style={[styles.group, { backgroundColor: colors.surface }]}>{children}</View>
    </View>
  );
}

export function Row({
  icon,
  label,
  value,
  onPress,
  trailing = "chevron",
  destructive,
  selected,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value?: string;
  /** Yoksa satır yalnız bilgi gösterir. */
  onPress?: () => void;
  trailing?: "chevron" | "external" | "none";
  destructive?: boolean;
  selected?: boolean;
}) {
  const { colors } = useTheme();
  const tone = destructive ? colors.alert : colors.ink;
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={value ? `${label}, ${value}` : label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      disabled={!onPress}
      onPress={onPress}
      android_ripple={{ color: colors.surfaceHover }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceHover }]}
    >
      <Ionicons name={icon} size={22} color={tone} />
      <View style={styles.texts}>
        <T style={destructive ? { color: colors.alert } : undefined}>{label}</T>
        {value ? (
          <T variant="small" tone="muted">
            {value}
          </T>
        ) : null}
      </View>
      {selected ? <Ionicons name="checkmark" size={22} color={colors.ink} /> : null}
      {onPress && selected === undefined && trailing !== "none" ? (
        <Ionicons
          name={trailing === "external" ? "open-outline" : "chevron-forward"}
          size={18}
          color={colors.inkMuted}
        />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: 6 },
  heading: { paddingHorizontal: 16 },
  group: { borderRadius: 18, overflow: "hidden" },
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  texts: { flex: 1 },
});
