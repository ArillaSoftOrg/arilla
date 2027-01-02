import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

/**
 * Hafif haptik geri bildirim (expo-haptics). Android'de sistemin dokunuş titreşimi (`performAndroidHapticsAsync`,
 * ek izin istemez), iOS'ta hafif/yumuşak çarpma. Hata ve desteklenmeyen cihaz sessizce yok sayılır.
 * Fiziksel titreşim emülatörde hissedilmez.
 */
export type HapticKind = "on" | "off" | "tap" | "release";

const ANDROID = {
  on: Haptics.AndroidHaptics.Toggle_On,
  off: Haptics.AndroidHaptics.Toggle_Off,
  tap: Haptics.AndroidHaptics.Virtual_Key,
  release: Haptics.AndroidHaptics.Virtual_Key_Release,
} as const;

const IOS = {
  on: Haptics.ImpactFeedbackStyle.Light,
  off: Haptics.ImpactFeedbackStyle.Soft,
  tap: Haptics.ImpactFeedbackStyle.Light,
  release: Haptics.ImpactFeedbackStyle.Soft,
} as const;

let enabled = true;

/** "Titreşim" tercihi; ses tercihinden ayrıdır (`sound.ts`). Kapalıyken haptik verilmez. */
export function setHapticsEnabled(on: boolean) {
  enabled = on;
}

export function hapticsEnabled() {
  return enabled;
}

export function haptic(kind: HapticKind) {
  if (!enabled) return;
  try {
    const done =
      Platform.OS === "android"
        ? Haptics.performAndroidHapticsAsync(ANDROID[kind])
        : Haptics.impactAsync(IOS[kind]);
    void done.catch(() => {});
  } catch {
    // Haptik isteğe bağlıdır.
  }
}
