import {
  IBMPlexSans_400Regular,
  IBMPlexSans_500Medium,
  IBMPlexSans_600SemiBold,
  useFonts,
} from "@expo-google-fonts/ibm-plex-sans";
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider as NavTheme,
  SplashScreen,
  Stack,
} from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect } from "react";
import { Linking } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { API_URL } from "../lib/api";
import { AuthProvider, useAuth } from "../lib/auth";
import { ConsentProvider } from "../lib/consent";
import { Notice } from "../ui/base";
import { DialogHost } from "../ui/dialog";
import { fonts, ThemeProvider, useTheme } from "../ui/theme";

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  // Yazı tipi paketle gelir; çalışma anında üçüncü taraf sunucudan çekilmez (karar 0009).
  const [loaded] = useFonts({
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_600SemiBold,
  });
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <ConsentProvider>{loaded ? <Navigator /> : null}</ConsentProvider>
            <DialogHost />
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Navigator() {
  const { colors, isDark } = useTheme();
  const { ready, updateRequired } = useAuth();

  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.paper);
  }, [colors]);

  const theme = isDark ? DarkTheme : DefaultTheme;
  return (
    <NavTheme
      value={{
        ...theme,
        colors: {
          ...theme.colors,
          primary: colors.ink,
          background: colors.paper,
          card: colors.paper,
          text: colors.ink,
          border: colors.line,
        },
      }}
    >
      <StatusBar style={isDark ? "light" : "dark"} />
      {updateRequired ? (
        <Notice
          title="Güncelleme gerekiyor"
          description="Devam etmek için uygulamayı mağazadan güncelle."
          action="Siteyi aç"
          onAction={() => void Linking.openURL(API_URL)}
        />
      ) : (
        <Stack
          screenOptions={{
            headerTitleStyle: { fontFamily: fonts.semibold },
            headerBackButtonDisplayMode: "minimal",
          }}
        >
          <Stack.Screen name="(drawer)" options={{ headerShown: false }} />
          <Stack.Screen name="chat/guest" options={{ title: "Arama" }} />
          <Stack.Screen name="product/[slug]" options={{ title: "Ürün" }} />
          <Stack.Screen name="trends/[slug]" options={{ title: "Trend" }} />
          <Stack.Screen name="login" options={{ title: "Giriş yap", presentation: "modal" }} />
          <Stack.Screen name="library" options={{ title: "Kütüphane" }} />
          <Stack.Screen name="settings" options={{ title: "Ayarlar" }} />
          <Stack.Screen
            name="account"
            options={{
              headerShown: false,
              presentation: "fullScreenModal",
              animation: "slide_from_bottom",
            }}
          />
          <Stack.Screen name="auth" options={{ headerShown: false }} />
        </Stack>
      )}
    </NavTheme>
  );
}
