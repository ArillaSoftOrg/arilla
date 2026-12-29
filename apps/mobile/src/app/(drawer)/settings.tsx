import Constants from "expo-constants";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { API_URL, api, errorText } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { prefs } from "../../lib/prefs";
import { Button, Chip, T } from "../../ui/base";
import { showDialog } from "../../ui/dialog";
import { useTheme } from "../../ui/theme";

const THEMES = [
  ["system", "Sistem"],
  ["light", "Açık"],
  ["dark", "Koyu"],
] as const;

const LINKS = [
  ["Gizlilik Politikası", "/gizlilik"],
  ["Kullanım Koşulları", "/kosullar"],
  ["Gelir ortaklığı açıklaması", "/affiliate-aciklamasi"],
  ["İletişim", "/iletisim"],
] as const;

export default function Settings() {
  const { choice, setChoice } = useTheme();
  const { signedIn, me, signOut, deleteAccount, refresh } = useAuth();
  const insets = useSafeAreaInsets();
  const [ai, setAi] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    void prefs.aiConsent().then(setAi);
  }, []);

  function confirmDelete() {
    showDialog(
      "Hesap silinsin mi?",
      "Sohbetlerin, kütüphanen ve tercihlerin kalıcı olarak silinir. Bu işlem geri alınamaz.",
      [
        { text: "Vazgeç" },
        {
          text: "Hesabı sil",
          destructive: true,
          onPress: () => {
            setDeleting(true);
            deleteAccount()
              .then(() => showDialog("Hesabın silindi"))
              .catch((error) => showDialog("Silinemedi", errorText(error)))
              .finally(() => setDeleting(false));
          },
        },
      ],
    );
  }

  async function revokePhoto() {
    try {
      await api("me/chat-image-consent", { method: "POST", body: { granted: false } });
      await refresh();
    } catch (error) {
      showDialog("Kaydedilemedi", errorText(error));
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 24 }}>
      <T variant="heading" accessibilityRole="header">
        Hesap
      </T>
      {signedIn ? (
        <>
          <T>{me?.user.displayName ?? me?.user.email ?? "Giriş yapıldı"}</T>
          <Button label="Çıkış yap" kind="secondary" onPress={() => void signOut()} />
        </>
      ) : (
        <Button label="Giriş yap" onPress={() => router.push("/login")} />
      )}

      <T variant="heading" accessibilityRole="header">
        Görünüm
      </T>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {THEMES.map(([value, label]) => (
          <Chip
            key={value}
            label={label}
            selected={choice === value}
            onPress={() => setChoice(value)}
          />
        ))}
      </View>

      <T variant="heading" accessibilityRole="header">
        İzinler
      </T>
      <T tone="muted">Yapay zekâya mesaj gönderme izni: {ai ? "verildi" : "verilmedi"}</T>
      {ai ? (
        <Button
          label="Yapay zekâ iznini geri al"
          kind="secondary"
          onPress={() => void prefs.setAiConsent(false).then(() => setAi(false))}
        />
      ) : null}
      {me?.chatImageConsent ? (
        <Button
          label="Fotoğraf iznini geri al"
          kind="secondary"
          onPress={() => void revokePhoto()}
        />
      ) : null}

      <T variant="heading" accessibilityRole="header">
        Yasal ve destek
      </T>
      {LINKS.map(([label, path]) => (
        <Button
          key={path}
          label={label}
          kind="plain"
          onPress={() => void Linking.openURL(`${API_URL}${path}`)}
        />
      ))}

      {signedIn ? (
        <Button label="Hesabı sil" kind="danger" busy={deleting} onPress={confirmDelete} />
      ) : null}
      <T variant="small" tone="muted">
        Sürüm {Constants.expoConfig?.version}
      </T>
    </ScrollView>
  );
}
