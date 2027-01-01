/**
 * Ekranların ortak düzeni. Üst boşluk elle verilmez: native başlık saydam değildir
 * (app/_layout.tsx), sistem içeriği başlığın ve Dynamic Island'ın altından başlatır.
 */
import { useHeaderHeight } from "expo-router/react-navigation";
import type { ReactNode, Ref } from "react";
import {
  KeyboardAvoidingView,
  ScrollView,
  type ScrollViewInstance,
  type ScrollViewProps,
  StyleSheet,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "./theme";

/** Kaydırılan ekran: alt güvenli alan ve açık klavye içeriği örtmez. */
export function ScreenScroll({
  contentStyle,
  ...props
}: Omit<ScrollViewProps, "contentContainerStyle"> & {
  contentStyle?: ViewStyle;
  ref?: Ref<ScrollViewInstance>;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ backgroundColor: colors.paper }}
      contentContainerStyle={[contentStyle, { paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      {...props}
    />
  );
}

/** Altta yazma alanı olan ekran: alan klavyenin hemen üstünde kalır. */
export function ComposerScreen({ children }: { children: ReactNode }) {
  const headerHeight = useHeaderHeight();
  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
    >
      {children}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
