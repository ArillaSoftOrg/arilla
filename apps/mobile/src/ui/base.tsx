import type { ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  type TextProps,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fonts, useTheme } from "./theme";

export function T({
  variant = "body",
  tone = "ink",
  style,
  ...props
}: TextProps & {
  variant?: "title" | "heading" | "body" | "small" | "strong";
  tone?: "ink" | "muted" | "secondary" | "alert" | "save";
}) {
  const { colors } = useTheme();
  const color = {
    ink: colors.ink,
    muted: colors.inkMuted,
    secondary: colors.inkSecondary,
    alert: colors.alert,
    save: colors.save,
  }[tone];
  // Büyük yazıda sabit satır yüksekliği harflerin altını keser (Android yazıyı ve satırı
  // farklı oranda büyütür); satır yüksekliği yazı tipine bırakılır.
  const large = useWindowDimensions().fontScale > 1.15;
  return (
    <Text
      {...props}
      style={[text[variant], large && { lineHeight: undefined }, { color }, style]}
    />
  );
}

const text = StyleSheet.create({
  title: { fontFamily: fonts.semibold, fontSize: 28, lineHeight: 34 },
  heading: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 24 },
  strong: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 24 },
  small: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
});

/** `brand`: dolu lime (giriş, mağazaya yönlendirme, gönderim). `primary`: işlevsel onay. */
export type ButtonKind = "brand" | "primary" | "secondary" | "plain" | "danger";

export function Button({
  label,
  onPress,
  kind = "primary",
  disabled,
  busy,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const background =
    kind === "brand" ? colors.brandActionBg : kind === "primary" ? colors.actionBg : "transparent";
  const color = {
    brand: colors.brandActionInk,
    primary: colors.actionInk,
    secondary: colors.ink,
    plain: colors.ink,
    danger: colors.alert,
  }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        base.button,
        {
          backgroundColor: background,
          borderColor:
            kind === "secondary" || kind === "danger" ? colors.lineStrong : "transparent",
          opacity: disabled ? 0.5 : pressed ? 0.7 : 1,
        },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <Text style={[text.strong, { color, textAlign: "center" }]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  disabled,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        base.chip,
        {
          borderColor: selected ? colors.selectedBg : colors.line,
          backgroundColor: selected
            ? pressed
              ? colors.selectedBgHover
              : colors.selectedBg
            : colors.surfaceRaised,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <T
        variant="small"
        style={selected && { color: colors.selectedInk, fontFamily: fonts.semibold }}
      >
        {label}
      </T>
    </Pressable>
  );
}

export function Loading({ label = "Yükleniyor…" }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View style={base.center} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.ink} />
      <T variant="small" tone="muted">
        {label}
      </T>
    </View>
  );
}

export function Notice({
  title,
  description,
  action,
  onAction,
  actionKind = "secondary",
}: {
  title: string;
  description?: string;
  action?: string;
  actionKind?: ButtonKind;
  onAction?: () => void;
}) {
  return (
    <View style={base.center} accessibilityLiveRegion="polite">
      <T variant="heading" style={base.centered}>
        {title}
      </T>
      {description ? (
        <T tone="muted" style={base.centered}>
          {description}
        </T>
      ) : null}
      {action && onAction ? <Button label={action} kind={actionKind} onPress={onAction} /> : null}
    </View>
  );
}

/** Alttan açılan sayfa; Android geri tuşu ve arka plana dokunma kapatır. */
export function Sheet({
  visible,
  onClose,
  title,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={base.fill} behavior="padding">
        <Pressable
          style={[base.scrim, { backgroundColor: colors.scrim }]}
          onPress={onClose}
          accessibilityLabel="Kapat"
        />
        <View
          style={[
            base.sheet,
            { backgroundColor: colors.surfaceRaised, paddingBottom: insets.bottom + 16 },
          ]}
          accessibilityViewIsModal
        >
          <ScrollView contentContainerStyle={base.sheetBody} keyboardShouldPersistTaps="handled">
            <T variant="heading">{title}</T>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const base = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  chip: {
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 14,
    justifyContent: "center",
  },
  center: { padding: 24, gap: 12, alignItems: "center", justifyContent: "center" },
  centered: { textAlign: "center" },
  fill: { flex: 1 },
  scrim: { flex: 1 },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: "80%" },
  sheetBody: { padding: 20, gap: 12 },
});
