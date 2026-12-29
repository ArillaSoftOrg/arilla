import Constants from "expo-constants";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { API_URL, api, errorText } from "../lib/api";
import { useAuth } from "../lib/auth";
import { prefs } from "../lib/prefs";
import { T } from "../ui/base";
import { showDialog } from "../ui/dialog";
import { Row, Section } from "../ui/rows";
import { useTheme } from "../ui/theme";

const THEMES = [
  ["system", "Sistem", "phone-portrait-outline"],
  ["light", "Açık", "sunny-outline"],
  ["dark", "Koyu", "moon-outline"],
] as const;

const LINKS = [
  ["Gizlilik Politikası", "/gizlilik", "shield-checkmark-outline"],
  ["Hizmet Şartları", "/kosullar", "document-text-outline"],
  ["Gelir ortaklığı açıklaması", "/affiliate-aciklamasi", "pricetag-outline"],
  ["İletişim", "/iletisim", "mail-outline"],
] as const;

export default function Settings() {
  const { colors, choice, setChoice } = useTheme();
  const { signedIn, me, signOut, deleteAccount, refresh } = useAuth();
  const insets = useSafeAreaInsets();
  const [ai, setAi] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    void prefs.aiConsent().then(setAi);
  }, []);

  function confirmSignOut() {
    showDialog("Çıkış yapılsın mı?", undefined, [
      { text: "Vazgeç" },
      { text: "Çıkış yap", onPress: () => void signOut().then(() => router.dismissTo("/")) },
    ]);
  }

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
              .then(() => {
                router.dismissTo("/");
                showDialog("Hesabın silindi");
              })
              .catch((error) => showDialog("Silinemedi", errorText(error)))
              .finally(() => setDeleting(false));
          },
        },
      ],
    );
  }

  function confirmRevoke(title: string, revoke: () => Promise<void>) {
    showDialog(title, "Bir sonraki kullanımda yeniden sorulur.", [
      { text: "Vazgeç" },
      {
        text: "İzni geri al",
        destructive: true,
        onPress: () =>
          void revoke().catch((error) => showDialog("Kaydedilemedi", errorText(error))),
      },
    ]);
  }

  const revokeAi = async () => {
    await prefs.setAiConsent(false);
    setAi(false);
  };
  const revokePhoto = async () => {
    await api("me/chat-image-consent", { method: "POST", body: { granted: false } });
    await refresh();
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.paper }}
      contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: insets.bottom + 24 }}
    >
      <Section title="Hesap">
        {signedIn ? (
          <>
            <Row
              icon="person-outline"
              label={me?.user.displayName ?? "Hesabım"}
              value={me?.user.email ?? undefined}
            />
            <Row
              icon="log-out-outline"
              label="Çıkış yap"
              trailing="none"
              onPress={confirmSignOut}
            />
          </>
        ) : (
          <Row icon="log-in-outline" label="Giriş yap" onPress={() => router.push("/login")} />
        )}
      </Section>

      <Section title="Görünüm">
        {THEMES.map(([value, label, icon]) => (
          <Row
            key={value}
            icon={icon}
            label={label}
            selected={choice === value}
            onPress={() => setChoice(value)}
          />
        ))}
      </Section>

      <Section title="İzinler">
        <Row
          icon="sparkles-outline"
          label="Yapay zekâya mesaj gönderme"
          value={ai ? "İzin verildi" : "İlk mesajda sorulur"}
          trailing="none"
          onPress={
            ai ? () => confirmRevoke("Yapay zekâ izni geri alınsın mı?", revokeAi) : undefined
          }
        />
        {signedIn ? (
          <Row
            icon="image-outline"
            label="Fotoğrafla arama"
            value={me?.chatImageConsent ? "İzin verildi" : "İlk fotoğrafta sorulur"}
            trailing="none"
            onPress={
              me?.chatImageConsent
                ? () => confirmRevoke("Fotoğraf izni geri alınsın mı?", revokePhoto)
                : undefined
            }
          />
        ) : null}
      </Section>

      <Section title="Gizlilik ve yasal">
        {LINKS.map(([label, path, icon]) => (
          <Row
            key={path}
            icon={icon}
            label={label}
            trailing="external"
            onPress={() => void WebBrowser.openBrowserAsync(`${API_URL}${path}`)}
          />
        ))}
      </Section>

      {signedIn ? (
        <Section>
          <Row
            icon="trash-outline"
            label={deleting ? "Hesap siliniyor…" : "Hesabı sil"}
            destructive
            trailing="none"
            onPress={deleting ? undefined : confirmDelete}
          />
        </Section>
      ) : null}

      <T variant="small" tone="muted" style={{ textAlign: "center" }}>
        Sürüm {Constants.expoConfig?.version}
      </T>
    </ScrollView>
  );
}
