import Constants from "expo-constants";
import { type Href, router } from "expo-router";
import { useEffect, useState } from "react";
import { useAuth } from "../../lib/auth";
import { haptic, hapticsEnabled, setHapticsEnabled } from "../../lib/haptics";
import { replayOnboarding } from "../../lib/onboarding";
import { prefs, type ThemeChoice } from "../../lib/prefs";
import { setSoundsEnabled, soundsEnabled } from "../../lib/sound";
import { ChoiceMenu, Row, Section, SwitchRow } from "../../ui/rows";
import { openWeb, SettingsPage } from "../../ui/settings";
import { useTheme } from "../../ui/theme";

const THEMES = [
  ["system", "Sistem", "phone-portrait-outline"],
  ["light", "Açık", "sunny-outline"],
  ["dark", "Koyu", "moon-outline"],
] as const satisfies readonly (readonly [ThemeChoice, string, string])[];

const go = (path: string) => () => router.push(path as Href);

export default function Settings() {
  const { choice, setChoice } = useTheme();
  const { signedIn, config } = useAuth();
  const [menu, setMenu] = useState<number | null>(null);
  const [sounds, setSounds] = useState(soundsEnabled);
  useEffect(() => {
    void prefs
      .sounds()
      .then(setSounds)
      .catch(() => {});
  }, []);
  const [vibration, setVibration] = useState(hapticsEnabled);
  useEffect(() => {
    void prefs
      .haptics()
      .then(setVibration)
      .catch(() => {});
  }, []);
  const changeVibration = (on: boolean) => {
    setVibration(on);
    setHapticsEnabled(on);
    void prefs.setHaptics(on).catch(() => {});
    if (on) haptic("on");
  };
  const changeSounds = (on: boolean) => {
    setSounds(on);
    setSoundsEnabled(on);
    void prefs.setSounds(on).catch(() => {});
  };
  // Eski sunucuda uçlar yoktur; çalışmayan satır gösterilmez.
  const full = signedIn && config?.settings === true;

  return (
    <SettingsPage>
      <Section title="Hesap">
        {signedIn ? (
          <Row icon="person-outline" label="Hesabı yönet" onPress={go("/settings/account")} />
        ) : (
          <Row icon="log-in-outline" label="Giriş yap" onPress={go("/login")} />
        )}
        {full ? (
          <Row
            icon="speedometer-outline"
            label="Kullanım sınırları"
            onPress={go("/settings/usage")}
          />
        ) : null}
      </Section>

      <Section title="Tercihler">
        {full ? (
          <>
            <Row
              icon="notifications-outline"
              label="Bildirimler"
              onPress={go("/settings/notifications")}
            />
            <Row icon="sparkles-outline" label="Kişisel Zekâ" onPress={go("/settings/personal")} />
          </>
        ) : null}
        <Row
          icon="contrast-outline"
          label="Tema"
          value={THEMES.find(([value]) => value === choice)?.[1]}
          trailing="menu"
          onPress={setMenu}
        />
        <SwitchRow
          icon="volume-medium-outline"
          label="Sesler"
          hint="Uygulamanın kendi sesleri. Titreşimden ayrıdır."
          value={sounds}
          onChange={changeSounds}
        />
        <SwitchRow
          icon="phone-portrait-outline"
          label="Titreşim"
          hint="Favori, yanıt ve mağaza için hafif titreşim."
          value={vibration}
          onChange={changeVibration}
        />
      </Section>

      <Section title="Gizlilik">
        {full ? (
          <Row
            icon="chatbubbles-outline"
            label="Sohbet geçmişi"
            onPress={go("/settings/history")}
          />
        ) : null}
        <Row
          icon="shield-checkmark-outline"
          label="Gizlilik Yardım Merkezi"
          onPress={go("/settings/privacy")}
        />
      </Section>

      <Section title="Destek alın">
        <Row
          icon="help-circle-outline"
          label="Yardım"
          trailing="external"
          onPress={() => openWeb("/sss")}
        />
        <Row
          icon="chatbox-ellipses-outline"
          label="Sorun bildir"
          trailing={full ? "chevron" : "external"}
          onPress={full ? go("/settings/problem") : () => openWeb("/geri-bildirim")}
        />
        <Row icon="information-circle-outline" label="Hakkında" onPress={go("/settings/about")} />
        <Row
          icon="download-outline"
          label="Güncellemeler"
          value={Constants.expoConfig?.version}
          onPress={go("/settings/updates")}
        />
      </Section>

      {/* Geçici geliştirme satırı: yalnız geliştirme derlemesinde görünür; yayın öncesi kaldırılır. */}
      {__DEV__ ? (
        <Section title="Geliştirici">
          <Row
            icon="refresh-outline"
            label="Tanıtımı yeniden başlat"
            onPress={() => void replayOnboarding()}
          />
        </Section>
      ) : null}

      <ChoiceMenu
        y={menu}
        options={THEMES}
        selected={choice}
        onSelect={setChoice}
        onClose={() => setMenu(null)}
      />
    </SettingsPage>
  );
}
