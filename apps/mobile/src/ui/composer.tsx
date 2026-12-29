import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Linking, Pressable, StyleSheet, TextInput, View } from "react-native";
import type { Draft } from "../lib/send";
import { Button, Sheet } from "./base";
import { showDialog } from "./dialog";
import { fonts, useTheme } from "./theme";

const OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7 };

export function Composer({
  onSend,
  placeholder,
  disabled,
  photos = true,
  initialText = "",
}: {
  /** `false` dönerse taslak korunur. */
  onSend: (draft: Draft) => Promise<boolean>;
  placeholder: string;
  disabled?: boolean;
  photos?: boolean;
  initialText?: string;
}) {
  const { colors } = useTheme();
  const [text, setText] = useState(initialText);
  const [photo, setPhoto] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [sending, setSending] = useState(false);
  const empty = !text.trim() && !photo;

  async function pick(source: "camera" | "library") {
    setPicking(false);
    if (source === "camera") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        showDialog("Kamera izni kapalı", "Fotoğraf çekmek için ayarlardan kamera iznini aç.", [
          { text: "Vazgeç" },
          { text: "Ayarları aç", onPress: () => void Linking.openSettings() },
        ]);
        return;
      }
    }
    const result =
      source === "camera"
        ? await ImagePicker.launchCameraAsync(OPTIONS)
        : await ImagePicker.launchImageLibraryAsync(OPTIONS);
    if (!result.canceled) setPhoto(result.assets[0]?.uri ?? null);
  }

  async function submit() {
    if (empty || sending) return;
    setSending(true);
    try {
      if (await onSend({ text: text.trim(), photo })) {
        setText("");
        setPhoto(null);
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <View
      style={[
        styles.box,
        { backgroundColor: colors.surfaceRaised, borderColor: colors.lineStrong },
      ]}
    >
      {photo ? (
        <View style={styles.preview}>
          <Image
            source={{ uri: photo }}
            style={styles.thumb}
            accessibilityLabel="Eklenen fotoğraf"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fotoğrafı kaldır"
            onPress={() => setPhoto(null)}
            style={styles.icon}
          >
            <Ionicons name="close" size={22} color={colors.ink} />
          </Pressable>
        </View>
      ) : null}
      <TextInput
        accessibilityLabel={placeholder}
        placeholder={placeholder}
        placeholderTextColor={colors.inkMuted}
        value={text}
        onChangeText={setText}
        multiline
        maxLength={500}
        style={[styles.input, { color: colors.ink }]}
      />
      <View style={styles.row}>
        {photos ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fotoğraf ekle"
            onPress={() => setPicking(true)}
            style={styles.icon}
          >
            <Ionicons name="camera-outline" size={24} color={colors.ink} />
          </Pressable>
        ) : (
          <View />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Gönder"
          accessibilityState={{ disabled: empty || disabled || sending }}
          disabled={empty || disabled || sending}
          onPress={() => void submit()}
          style={[
            styles.send,
            { backgroundColor: colors.accent, opacity: empty || disabled || sending ? 0.4 : 1 },
          ]}
        >
          <Ionicons name="arrow-up" size={22} color={colors.accentForeground} />
        </Pressable>
      </View>
      <Sheet visible={picking} onClose={() => setPicking(false)} title="Fotoğraf ekle">
        <Button label="Fotoğraf çek" onPress={() => void pick("camera")} />
        <Button label="Galeriden seç" kind="secondary" onPress={() => void pick("library")} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: 22, padding: 10, gap: 6 },
  input: {
    fontFamily: fonts.regular,
    fontSize: 16,
    minHeight: 44,
    maxHeight: 140,
    paddingHorizontal: 6,
    textAlignVertical: "top",
  },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  preview: { flexDirection: "row", alignItems: "center", gap: 8 },
  thumb: { width: 64, height: 64, borderRadius: 10 },
});
