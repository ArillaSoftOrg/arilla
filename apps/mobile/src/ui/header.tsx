import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { router, useNavigation } from "expo-router";
import { type ColorValue, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { useAuth } from "../lib/auth";
import { useAnchor } from "./brand-anchor";
import { fonts, useTheme } from "./theme";

export function IconButton({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.touch, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Ionicons name={icon} size={25} color={colors.ink} />
    </Pressable>
  );
}

/** Profil görseli; yoksa adın baş harfi marka rengiyle. */
export function Avatar({ size }: { size: number }) {
  const { colors } = useTheme();
  const { me } = useAuth();
  const round = { width: size, height: size, borderRadius: size / 2 };
  if (me?.user.avatarUrl) {
    return <Image source={{ uri: me.user.avatarUrl }} style={round} />;
  }
  const initial = (me?.user.displayName ?? me?.user.email ?? "").trim().charAt(0);
  return (
    <View style={[styles.center, round, { backgroundColor: colors.avatarBg }]}>
      <Text style={{ fontFamily: fonts.semibold, fontSize: size * 0.45, color: colors.avatarInk }}>
        {initial.toLocaleUpperCase("tr-TR")}
      </Text>
    </View>
  );
}

/**
 * Ana ekranın "ManiCepte" başlığı. Varsayılan başlıkla aynı yazı stili; açılış animasyonu
 * (intro.tsx) gerçek konumunu/boyutunu ölçüp buraya iner.
 */
export function HeaderBrand({
  children,
  tintColor,
}: {
  children?: string;
  tintColor?: ColorValue | null;
}) {
  const { colors } = useTheme();
  const anchor = useAnchor("title");
  return (
    <View ref={anchor.ref} collapsable={false} style={styles.brand}>
      <Animated.Text
        numberOfLines={1}
        style={[
          {
            fontFamily: fonts.semibold,
            fontSize: Platform.select({ ios: 17, default: 20 }),
            color: tintColor ?? colors.ink,
          },
          anchor.style,
        ]}
      >
        {children}
      </Animated.Text>
    </View>
  );
}

export function MenuButton() {
  const navigation = useNavigation();
  return (
    <IconButton
      icon="menu"
      label="Menüyü aç"
      onPress={() => navigation.dispatch({ type: "OPEN_DRAWER" })}
    />
  );
}

export function HeaderActions() {
  const { signedIn } = useAuth();
  const { colors } = useTheme();
  return (
    <View style={styles.actions}>
      <IconButton
        icon="bookmarks-outline"
        label="Kütüphane"
        onPress={() => router.push("/library")}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Hesap menüsü"
        onPress={() => router.push("/account")}
        style={({ pressed }) => [styles.touch, { opacity: pressed ? 0.6 : 1 }]}
      >
        {signedIn ? (
          <Avatar size={30} />
        ) : (
          <Ionicons name="person-circle-outline" size={30} color={colors.ink} />
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  touch: { width: 46, height: 46, alignItems: "center", justifyContent: "center" },
  center: { alignItems: "center", justifyContent: "center" },
  brand: { alignSelf: "flex-start" },
  actions: { flexDirection: "row", alignItems: "center", paddingRight: 4 },
});
