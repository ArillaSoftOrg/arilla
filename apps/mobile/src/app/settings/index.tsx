import Constants from "expo-constants";
import { type Href, router } from "expo-router";
import { useState } from "react";
import { useAuth } from "../../lib/auth";
import type { ThemeChoice } from "../../lib/prefs";
import { ChoiceMenu, Row, Section } from "../../ui/rows";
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
