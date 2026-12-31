import { Ionicons } from "@expo/vector-icons";
import type { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Switch, useWindowDimensions, View } from "react-native";
import { T } from "./base";
import { fonts, useTheme } from "./theme";

type Icon = keyof typeof Ionicons.glyphMap;

/** Ayar ve hesap ekranlarının başlıklı satır grubu; kart ve zemin yok. */
export function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View>
      {title ? (
        <T variant="small" tone="muted" accessibilityRole="header" style={styles.heading}>
          {title}
        </T>
      ) : null}
      {children}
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
}: {
  icon?: Icon;
  label: string;
  /** Sağda gösterilen güncel değer. */
  value?: string;
  /** Yoksa satır yalnız bilgi gösterir. `y`: dokunulan yükseklik (menü konumu). */
  onPress?: (y: number) => void;
  trailing?: "chevron" | "external" | "menu" | "none";
  destructive?: boolean;
}) {
  const { colors } = useTheme();
  const tone = destructive ? colors.alert : colors.ink;
  const mark =
    trailing === "external"
      ? "open-outline"
      : trailing === "menu"
        ? "chevron-expand"
        : "chevron-forward";
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={value ? `${label}, ${value}` : label}
      disabled={!onPress}
      onPress={(event) => onPress?.(event.nativeEvent.pageY)}
      android_ripple={{ color: colors.surfaceHover }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceHover }]}
    >
      {icon ? <Ionicons name={icon} size={21} color={tone} /> : null}
      <T style={[styles.label, { color: tone }]}>{label}</T>
      {value ? (
        <T tone="muted" numberOfLines={1} style={styles.value}>
          {value}
        </T>
      ) : null}
      {onPress && trailing !== "none" ? (
        <Ionicons name={mark} size={17} color={colors.inkMuted} />
      ) : null}
    </Pressable>
  );
}

export function SwitchRow({
  icon,
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  icon?: Icon;
  label: string;
  /** Yalnız iznin kapsamını anlatmak gerektiğinde. */
  hint?: string;
  value: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={[styles.row, disabled && styles.disabled]}
    >
      {icon ? <Ionicons name={icon} size={21} color={colors.ink} /> : null}
      <View style={styles.label}>
        <T>{label}</T>
        {hint ? (
          <T variant="small" tone="muted">
            {hint}
          </T>
        ) : null}
      </View>
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
        <Switch
          value={value}
          disabled={disabled}
          // Web'deki anahtar (hesap/gizlilik): açıkken koyu yol, lime düğme.
          trackColor={{ false: colors.lineStrong, true: colors.featureBg }}
          thumbColor={value ? colors.featureAccent : colors.surfaceRaised}
          ios_backgroundColor={colors.lineStrong}
        />
      </View>
    </Pressable>
  );
}

/** Dokunulan satırın yanında açılan küçük seçim menüsü. */
export function ChoiceMenu<V extends string>({
  y,
  options,
  selected,
  onSelect,
  onClose,
}: {
  /** `null` iken kapalı. */
  y: number | null;
  options: readonly (readonly [V, string, Icon])[];
  selected: V;
  onSelect: (value: V) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const size = options.length * 48 + 12;
  return (
    <Modal visible={y !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.fill} accessibilityLabel="Kapat" onPress={onClose}>
        <View
          accessibilityViewIsModal
          style={[
            styles.menu,
            {
              top: Math.max(48, Math.min((y ?? 0) + 12, height - size - 48)),
              backgroundColor: colors.surfaceRaised,
              borderColor: colors.line,
              shadowColor: colors.scrim,
            },
          ]}
        >
          {options.map(([value, label, icon]) => {
            const active = value === selected;
            const color = active ? colors.selectedInk : colors.ink;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ checked: active }}
                android_ripple={{ color: colors.surfaceHover }}
                onPress={() => {
                  onSelect(value);
                  onClose();
                }}
                style={[styles.option, active && { backgroundColor: colors.selectedBg }]}
              >
                <Ionicons name={icon} size={19} color={color} />
                <T style={[styles.label, { color }, active && { fontFamily: fonts.semibold }]}>
                  {label}
                </T>
                {active ? <Ionicons name="checkmark" size={19} color={color} /> : null}
              </Pressable>
            );
          })}
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  heading: { paddingHorizontal: 20, paddingBottom: 4 },
  row: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  label: { flex: 1 },
  value: { flexShrink: 1, maxWidth: "58%" },
  disabled: { opacity: 0.5 },
  fill: { flex: 1 },
  menu: {
    position: "absolute",
    right: 16,
    width: 200,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 6,
    elevation: 6,
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  option: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
  },
});
