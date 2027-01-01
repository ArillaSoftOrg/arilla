/** Ana ekran ve sohbetin ortak, ekranın altına sabit mesaj alanı (karar 0350). */
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Keyboard, Linking, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../lib/auth";
import { useDictation } from "../lib/dictation";
import { prefs } from "../lib/prefs";
import type { Draft } from "../lib/send";
import { Button, Sheet, T } from "./base";
import { showDialog } from "./dialog";
import { Row } from "./rows";
import { fonts, useTheme } from "./theme";
import { useTypeScale } from "./type-scale";

const OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7 };
const MAX_LENGTH = 1000;
const PLACEHOLDER = "Ne arıyorsun?";

/** Yapıştırılan metinden bağlantı; şema yazılmamışsa https varsayılır. */
function parseLink(raw: string): string | null {
  const value = raw.trim();
  if (!value || /\s/.test(value)) return null;
  const full = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  return /^https?:\/\/[^/?#]+\.[^/?#]{2,}/i.test(full) ? full : null;
}

export function Composer({
  onSend,
  disabled,
}: {
  /** `false` dönerse taslak korunur. */
  onSend: (draft: Draft) => Promise<boolean>;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const { config } = useAuth();
  const insets = useSafeAreaInsets();
  const { large, fontScale, height } = useTypeScale();
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"add" | "link" | "voice" | null>(null);
  const [link, setLink] = useState("");
  const [sending, setSending] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const write = useCallback((value: string) => setText(value.slice(0, MAX_LENGTH)), []);
  const { listening, start, stop, cancel } = useDictation(write);
  const ready = (text.trim() !== "" || photo !== null) && !disabled && !sending;
  const url = parseLink(link);

  useEffect(() => {
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", () =>
      setKeyboard(true),
    );
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () =>
      setKeyboard(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // Çekmece ekranları bağlı kalır; başka ekrana geçince mikrofon açık kalmasın.
  useFocusEffect(useCallback(() => cancel, [cancel]));

  async function pick(source: "camera" | "library") {
    setSheet(null);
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

  function addLink() {
    if (!url) return;
    const next = text.trim() ? `${text.trim()} ${url}` : url;
    if (next.length > MAX_LENGTH) {
      showDialog("Bağlantı çok uzun", "Bağlantıyı kısaltıp ya da metni azaltıp tekrar dene.");
      return;
    }
    cancel();
    setText(next);
    setLink("");
    setSheet(null);
  }

  async function toggleVoice() {
    if (listening) return stop();
    if (!(await prefs.voiceNotice())) {
      Keyboard.dismiss();
      return setSheet("voice");
    }
    await start(text);
  }

  async function acceptVoice() {
    setSheet(null);
    await prefs.setVoiceNotice();
    await start(text);
  }

  async function submit() {
    if (!ready) return;
    cancel();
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

  const input = (
    <TextInput
      accessibilityLabel={PLACEHOLDER}
      placeholder={listening ? "Dinliyorum…" : PLACEHOLDER}
      placeholderTextColor={colors.inkMuted}
      value={text}
      onChangeText={(value) => {
        // Elle düzenleme sesin üstüne yazılmasın.
        cancel();
        setText(value);
      }}
      multiline
      maxLength={MAX_LENGTH}
      style={[
        styles.input,
        { color: colors.ink },
        // Büyük yazıda sabit satır yüksekliği harflerin altını keser; alan yazıyla büyür.
        large && {
          flex: 0,
          lineHeight: undefined,
          minHeight: Math.ceil(44 * fontScale),
          maxHeight: Math.max(Math.ceil(44 * fontScale), Math.round(height * 0.3)),
          paddingHorizontal: 10,
        },
      ]}
    />
  );

  return (
    <View style={[styles.dock, { paddingBottom: keyboard ? 8 : insets.bottom + 8 }]}>
      <View
        style={[
          styles.box,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor: listening ? colors.ink : colors.lineStrong,
          },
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
        {large ? input : null}
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ekle"
            onPress={() => {
              Keyboard.dismiss();
              setSheet("add");
            }}
            style={styles.icon}
          >
            <Ionicons name="add" size={27} color={colors.ink} />
          </Pressable>
          {large ? <View style={styles.spacer} /> : input}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={listening ? "Dinlemeyi bitir" : "Sesle yaz"}
            accessibilityState={{ selected: listening }}
            onPress={() => void toggleVoice()}
            style={[styles.icon, listening && { backgroundColor: colors.surfaceHover }]}
          >
            <Ionicons name={listening ? "stop" : "mic-outline"} size={23} color={colors.ink} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Gönder"
            accessibilityState={{ disabled: !ready }}
            disabled={!ready}
            onPress={() => void submit()}
            style={[styles.icon, { backgroundColor: ready ? colors.brand : colors.surfaceHover }]}
          >
            <Ionicons name="arrow-up" size={22} color={ready ? colors.onBrand : colors.inkMuted} />
          </Pressable>
        </View>
      </View>

      <T variant="small" tone="muted" style={{ textAlign: "center", paddingTop: 4 }}>
        Yapay zekâ hata yapabilir. Kişisel bilgi yazma.
      </T>
      <Sheet visible={sheet === "add"} onClose={() => setSheet(null)} title="Ekle">
        <View style={styles.options}>
          <Row
            icon="camera-outline"
            label="Kamera"
            trailing="none"
            onPress={() => void pick("camera")}
          />
          <Row
            icon="image-outline"
            label="Galeriden fotoğraf"
            trailing="none"
            onPress={() => void pick("library")}
          />
          {config?.link !== false ? (
            <Row
              icon="link-outline"
              label="Bağlantı"
              trailing="none"
              onPress={() => setSheet("link")}
            />
          ) : null}
        </View>
      </Sheet>
      <Sheet visible={sheet === "link"} onClose={() => setSheet(null)} title="Ürün bağlantısı">
        <TextInput
          accessibilityLabel="Ürün bağlantısı"
          placeholder="https://…"
          placeholderTextColor={colors.inkMuted}
          value={link}
          onChangeText={setLink}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="done"
          onSubmitEditing={addLink}
          style={[styles.link, { borderColor: colors.lineStrong, color: colors.ink }]}
        />
        <Button label="Mesaja ekle" disabled={!url} onPress={addLink} />
        <Button label="Vazgeç" kind="plain" onPress={() => setSheet(null)} />
      </Sheet>
      <Sheet visible={sheet === "voice"} onClose={() => setSheet(null)} title="Sesle yazma">
        <T>
          Konuşman, cihazının konuşma tanıma hizmetiyle (Google ya da Apple) metne dönüştürülür ve
          bu hizmetin sunucularına gönderilebilir. ManiCepte sesini almaz ve saklamaz. Metni
          göndermeden önce düzenleyebilirsin.
        </T>
        <Button label="Devam et" onPress={() => void acceptVoice()} />
        <Button label="Vazgeç" kind="secondary" onPress={() => setSheet(null)} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  options: { marginHorizontal: -20 },
  dock: { paddingHorizontal: 12, paddingTop: 8 },
  box: { borderWidth: 1, borderRadius: 28, padding: 5 },
  row: { flexDirection: "row", alignItems: "flex-end", gap: 2 },
  spacer: { flex: 1 },
  input: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    minHeight: 44,
    maxHeight: 140,
    paddingHorizontal: 4,
    paddingVertical: 11,
    textAlignVertical: "center",
  },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  preview: { flexDirection: "row", alignItems: "center", gap: 8, padding: 6 },
  thumb: { width: 64, height: 64, borderRadius: 14 },
  link: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontFamily: fonts.regular,
    fontSize: 16,
  },
});
