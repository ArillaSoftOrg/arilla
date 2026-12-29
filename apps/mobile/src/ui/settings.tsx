/** Ayar ekranlarının ortak parçaları (karar 0350). */
import type { MobileConsentKind, MobileSettings } from "@contract";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { type ReactNode, useEffect, useState } from "react";
import { ScrollView, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { API_URL, api, errorText } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useLoad } from "../lib/useLoad";
import { Loading, Notice } from "./base";
import { showDialog } from "./dialog";
import { SwitchRow } from "./rows";
import { useTheme } from "./theme";

export const openWeb = (path: string) => void WebBrowser.openBrowserAsync(`${API_URL}${path}`);

export function SettingsPage({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ backgroundColor: colors.paper }}
      contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

/** Hesaptaki güncel ayarlarla çizilen ekran; giriş, yükleme ve hata durumları burada. */
export function WithSettings({
  children,
}: {
  children: (data: MobileSettings, reload: () => Promise<void>) => ReactNode;
}) {
  const { signedIn } = useAuth();
  const { data, error, reload } = useLoad<MobileSettings>(signedIn ? "me/settings" : null);
  if (!signedIn) {
    return (
      <Notice title="Giriş yapmalısın" action="Giriş yap" onAction={() => router.push("/login")} />
    );
  }
  if (data) return <SettingsPage>{children(data, reload)}</SettingsPage>;
  return error ? (
    <Notice
      title="Yüklenemedi"
      description={error}
      action="Tekrar dene"
      onAction={() => void reload()}
    />
  ) : (
    <Loading />
  );
}

/** Hesaba kaydedilen izin anahtarı; kaydedilemezse eski haline döner. */
export function ConsentSwitch({
  kind,
  settings,
  reload,
  ...row
}: {
  kind: MobileConsentKind;
  settings: MobileSettings;
  reload: () => Promise<void>;
  icon?: Parameters<typeof SwitchRow>[0]["icon"];
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  const saved = settings.consents[kind];
  const [value, setValue] = useState(saved);
  const [saving, setSaving] = useState(false);
  useEffect(() => setValue(saved), [saved]);

  async function change(granted: boolean) {
    if (saving) return;
    setValue(granted);
    setSaving(true);
    try {
      await api("me/consents", { method: "POST", body: { kind, granted } });
      await reload();
    } catch (error) {
      setValue(!granted);
      showDialog("Kaydedilemedi", errorText(error));
    } finally {
      setSaving(false);
    }
  }
  return <SwitchRow {...row} value={value} onChange={(next) => void change(next)} />;
}

const styles = StyleSheet.create({ page: { paddingTop: 12, gap: 22 } });
