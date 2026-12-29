import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { api, errorText } from "../../lib/api";
import { Button, T } from "../../ui/base";
import { showDialog } from "../../ui/dialog";
import { SettingsPage } from "../../ui/settings";
import { fonts, useTheme } from "../../ui/theme";

export default function Problem() {
  const { colors } = useTheme();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    try {
      await api("problems", { method: "POST", body: { message: text.trim() } });
      router.back();
      showDialog("Bildirimin alındı", "Teşekkürler, inceleyeceğiz.");
    } catch (error) {
      showDialog("Gönderilemedi", errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsPage>
      <View style={styles.body}>
        <TextInput
          accessibilityLabel="Sorunun açıklaması"
          placeholder="Ne oldu, ne bekliyordun?"
          placeholderTextColor={colors.inkMuted}
          value={text}
          onChangeText={setText}
          multiline
          autoFocus
          maxLength={2000}
          style={[styles.input, { borderColor: colors.lineStrong, color: colors.ink }]}
        />
        <T variant="small" tone="muted">
          Uygulama ve telefon sürümü eklenir. Kişisel bilgi yazma.
        </T>
        <Button
          label="Gönder"
          busy={busy}
          disabled={text.trim().length < 10}
          onPress={() => void send()}
        />
      </View>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, gap: 14 },
  input: {
    minHeight: 160,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    fontFamily: fonts.regular,
    fontSize: 16,
    lineHeight: 23,
    textAlignVertical: "top",
  },
});
