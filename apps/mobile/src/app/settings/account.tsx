/** Hesabı yönet (karar 0350): profil, hesap bilgileri, çıkış ve hesap silme. */
import type { MobileSettings } from "@contract";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { api, errorText } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useLoad } from "../../lib/useLoad";
import { Button, Notice, Sheet } from "../../ui/base";
import { showDialog } from "../../ui/dialog";
import { Avatar } from "../../ui/header";
import { Row, Section } from "../../ui/rows";
import { openWeb, SettingsPage } from "../../ui/settings";
import { fonts, useTheme } from "../../ui/theme";

const METHODS: Record<MobileSettings["account"]["methods"][number], string> = {
  google: "Google",
  apple: "Apple",
  phone: "Telefon",
  password: "E-posta ve şifre",
};

export default function ManageAccount() {
  const { colors } = useTheme();
  const { signedIn, me, config, signOut, deleteAccount, refresh } = useAuth();
  const full = signedIn && config?.settings === true;
  const { data } = useLoad<MobileSettings>(full ? "me/settings" : null);
  const [name, setName] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  if (!signedIn) {
    return (
      <Notice
        title="Giriş yapmalısın"
        action="Giriş yap"
        actionKind="brand"
        onAction={() => router.push("/login")}
      />
    );
  }

  async function saveName() {
    const next = name?.trim();
    if (!next) return;
    setName(null);
    try {
      await api("me", { method: "PATCH", body: { displayName: next } });
      await refresh();
    } catch (error) {
      showDialog("Kaydedilemedi", errorText(error));
    }
  }

  function confirmSignOut() {
    showDialog("Çıkış yapılsın mı?", undefined, [
      { text: "Vazgeç" },
      {
        text: "Çıkış yap",
        neutral: true,
        onPress: () => void signOut().then(() => router.dismissTo("/")),
      },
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

  const methods = data?.account.methods.map((method) => METHODS[method]).join(", ");
  return (
    <SettingsPage>
      <View style={styles.avatar}>
        <Avatar size={72} />
      </View>
      <Section title="Profil bilgileri">
        <Row
          icon="person-outline"
          label="Ad"
          value={me?.user.displayName ?? "Eklenmedi"}
          onPress={full ? () => setName(me?.user.displayName ?? "") : undefined}
        />
      </Section>
      <Section title="Hesap bilgileri">
        <Row icon="mail-outline" label="E-posta" value={me?.user.email ?? "Bağlı değil"} />
        {methods ? <Row icon="key-outline" label="Giriş yöntemi" value={methods} /> : null}
        {data ? (
          <Row
            icon="calendar-outline"
            label="Üyelik tarihi"
            value={new Date(data.account.createdAt).toLocaleDateString("tr-TR", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          />
        ) : null}
        {data?.account.methods.includes("password") ? (
          <Row
            icon="lock-closed-outline"
            label="Şifreyi değiştir"
            trailing="external"
            onPress={() => openWeb("/hesap/sifre")}
          />
        ) : null}
      </Section>
      <Section>
        <Row icon="log-out-outline" label="Çıkış yap" trailing="none" onPress={confirmSignOut} />
        <Row
          icon="trash-outline"
          label={deleting ? "Hesap siliniyor…" : "Hesabı sil"}
          destructive
          trailing="none"
          onPress={deleting ? undefined : confirmDelete}
        />
      </Section>
      <Sheet visible={name !== null} onClose={() => setName(null)} title="Adını düzenle">
        <TextInput
          accessibilityLabel="Ad"
          value={name ?? ""}
          onChangeText={setName}
          maxLength={60}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={() => void saveName()}
          style={[styles.input, { borderColor: colors.lineStrong, color: colors.ink }]}
        />
        <Button
          label="Kaydet"
          kind="secondary"
          disabled={!name?.trim()}
          onPress={() => void saveName()}
        />
        <Button label="Vazgeç" kind="plain" onPress={() => setName(null)} />
      </Sheet>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  avatar: { alignItems: "center", paddingTop: 4 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontFamily: fonts.regular,
    fontSize: 16,
  },
});
