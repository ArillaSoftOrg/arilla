import {
  IBMPlexSans_400Regular,
  IBMPlexSans_500Medium,
  IBMPlexSans_600SemiBold,
  IBMPlexSans_700Bold,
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
import { useEffect, useRef, useState } from "react";
import { Linking, Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { API_URL } from "../lib/api";
import { AuthProvider, useAuth } from "../lib/auth";
import { ConsentProvider } from "../lib/consent";
import { setHapticsEnabled } from "../lib/haptics";
import { finishOnboarding, onReplayOnboarding, shouldShowOnboarding } from "../lib/onboarding";
import { prefs } from "../lib/prefs";
import { SavedProvider } from "../lib/saved";
import { preloadSounds, setSoundsEnabled } from "../lib/sound";
import { Notice } from "../ui/base";
import { DialogHost } from "../ui/dialog";
import { Intro } from "../ui/intro";
import { Onboarding } from "../ui/onboarding";
import { fonts, ThemeProvider, useTheme } from "../ui/theme";

void SplashScreen.preventAutoHideAsync();

const SETTINGS = [
  ["index", "Ayarlar"],
  ["account", "Hesabı yönet"],
  ["usage", "Kullanım sınırları"],
  ["notifications", "Bildirimler"],
  ["personal", "Kişisel Zekâ"],
  ["history", "Sohbet geçmişi"],
  ["privacy", "Gizlilik Yardım Merkezi"],
  ["permissions", "Veri ve izin yönetimi"],
  ["problem", "Sorun bildir"],
  ["about", "Hakkında"],
  ["updates", "Güncellemeler"],
  ["licenses", "Açık kaynak lisansları"],
] as const;

export default function RootLayout() {
  // Uygulama sesleri önceden yüklenir; çalma anında dosya okunmaz.
  useEffect(() => {
    void preloadSounds();
    // Kayıtlı "Sesler" tercihi; okunamazsa varsayılan (açık) kalır.
    prefs
      .sounds()
      .then(setSoundsEnabled)
      .catch(() => {});
    prefs
      .haptics()
      .then(setHapticsEnabled)
      .catch(() => {});
  }, []);
  // Yazı tipi paketle gelir; çalışma anında üçüncü taraf sunucudan çekilmez (karar 0009).
  const [loaded] = useFonts({
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_600SemiBold,
    IBMPlexSans_700Bold,
  });
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <SavedProvider>
              <ConsentProvider>{loaded ? <Navigator /> : null}</ConsentProvider>
            </SavedProvider>
            <DialogHost />
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const PLAY_URL = "https://play.google.com/store/apps/details?id=com.manicepte.app";

function Navigator() {
  const { colors, isDark } = useTheme();
  const { ready, updateRequired } = useAuth();
  /** Tanıtım yalnız ilk açılışta (tamamlanma/atlama kalıcı); okunamazsa uygulamayı bekletmez. */
  const [onboarding, setOnboarding] = useState<boolean | null>(null);
  const [introPlaying, setIntroPlaying] = useState<boolean | null>(null);

  useEffect(() => {
    void shouldShowOnboarding().then((show) => {
      setOnboarding(show);
      // Açılış animasyonu kararı bir kez: ilk kurulumda (tanıtım gösterilecek) oynamaz.
      setIntroPlaying((current) => current ?? !show);
    });
    // Geliştirme: tanıtım ayarlardan yeniden başlatılabilir.
    return onReplayOnboarding(() => setOnboarding(true));
  }, []);
  /**
   * Açılış animasyonu yalnız bu süreçte bir kez oynar; arka plandan dönüş yeniden oynatmaz. İlk kurulumda
   * (tanıtım gösterilecekse) hiç oynamaz: tanıtım → ana sayfa. Karar, tanıtım durumu okununca bir kez verilir
   * (`null` = henüz belli değil; bu sürede yerel açılış ekranı görünür kalır).
   */
  const [introShown, setIntroShown] = useState(false);
  const splashHidden = useRef(false);
  const appReady = ready && onboarding !== null;
  useEffect(() => {
    // Intro ilk karesini çizince ya da intro hiç oynamıyorsa (ilk kurulum, Hareketi azalt) uygulama hazır olunca.
    if (splashHidden.current || !(introShown || (introPlaying === false && appReady))) return;
    splashHidden.current = true;
    SplashScreen.hide();
  }, [introShown, introPlaying, appReady]);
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
          action={Platform.OS === "android" ? "Google Play'i aç" : "Siteyi aç"}
          // iOS mağaza kimliği yayın öncesinde bilinmiyor; o zamana kadar site açılır.
          onAction={() => void Linking.openURL(Platform.OS === "android" ? PLAY_URL : API_URL)}
        />
      ) : onboarding === true ? (
        <Onboarding
          onFinish={(result) => {
            setOnboarding(false);
            void finishOnboarding(result);
          }}
        />
      ) : (
        <Stack
          screenOptions={{
            headerTitleStyle: { fontFamily: fonts.semibold },
            headerBackButtonDisplayMode: "minimal",
            headerShadowVisible: false,
            // iOS 26+: başlık belirtilmezse saydam sayılır ve içerik altında kalır.
            headerTransparent: false,
          }}
        >
          <Stack.Screen name="(drawer)" options={{ headerShown: false }} />
          <Stack.Screen name="chat/guest" options={{ title: "Arama" }} />
          <Stack.Screen name="product/[slug]" options={{ title: "Ürün" }} />
          <Stack.Screen name="trends/[slug]" options={{ title: "Trend" }} />
          <Stack.Screen name="login" options={{ title: "Giriş yap", presentation: "modal" }} />
          <Stack.Screen name="library" options={{ title: "Kütüphane" }} />
          {SETTINGS.map(([name, title]) => (
            <Stack.Screen key={name} name={`settings/${name}`} options={{ title }} />
          ))}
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
      {introPlaying === true ? (
        // Seçilen açılış: B Küçülen Logo, 600 ms, Sine (Intro'nun varsayılan süre/eğrisi).
        <Intro
          variant="shrink"
          ready={appReady}
          onShown={() => setIntroShown(true)}
          onDone={() => setIntroPlaying(false)}
        />
      ) : null}
    </NavTheme>
  );
}
