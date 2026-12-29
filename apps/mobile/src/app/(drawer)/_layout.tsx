import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { router, useNavigation } from "expo-router";
import { Drawer } from "expo-router/drawer";
import { Pressable, StyleSheet } from "react-native";
import { useAuth } from "../../lib/auth";
import { fonts, useTheme } from "../../ui/theme";

const ITEMS = [
  ["index", "Yeni sohbet", "create-outline"],
  ["discover", "Keşfet", "compass-outline"],
  ["trends", "Trendler", "trending-up-outline"],
  ["library", "Kütüphane", "bookmark-outline"],
  ["history", "Sohbet geçmişi", "time-outline"],
  ["settings", "Ayarlar", "settings-outline"],
] as const;

function MenuButton() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Menüyü aç"
      onPress={() => navigation.dispatch({ type: "OPEN_DRAWER" })}
      style={styles.profile}
    >
      <Ionicons name="menu" size={26} color={colors.ink} />
    </Pressable>
  );
}

function Profile() {
  const { colors } = useTheme();
  const { signedIn, me } = useAuth();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={signedIn ? "Hesabım" : "Giriş yap"}
      onPress={() => router.push(signedIn ? "/settings" : "/login")}
      style={styles.profile}
    >
      {me?.user.avatarUrl ? (
        <Image source={{ uri: me.user.avatarUrl }} style={styles.avatar} />
      ) : (
        <Ionicons
          name={signedIn ? "person-circle" : "person-circle-outline"}
          size={30}
          color={colors.ink}
        />
      )}
    </Pressable>
  );
}

export default function DrawerLayout() {
  const { colors } = useTheme();
  return (
    <Drawer
      screenOptions={{
        headerRight: () => <Profile />,
        headerLeft: () => <MenuButton />,
        headerTitleStyle: { fontFamily: fonts.semibold },
        headerShadowVisible: false,
        drawerLabelStyle: { fontFamily: fonts.medium },
        drawerActiveTintColor: colors.ink,
        drawerInactiveTintColor: colors.inkSecondary,
        drawerActiveBackgroundColor: colors.surfaceHover,
        drawerStyle: { backgroundColor: colors.paper },
      }}
    >
      {ITEMS.map(([name, label, icon]) => (
        <Drawer.Screen
          key={name}
          name={name}
          options={{
            drawerLabel: label,
            title: name === "index" ? "ManiCepte" : label,
            drawerIcon: ({ color, size }) => (
              <Ionicons name={icon} color={color as string} size={size} />
            ),
          }}
        />
      ))}
    </Drawer>
  );
}

const styles = StyleSheet.create({
  profile: { width: 48, height: 44, alignItems: "center", justifyContent: "center" },
  avatar: { width: 30, height: 30, borderRadius: 15 },
});
