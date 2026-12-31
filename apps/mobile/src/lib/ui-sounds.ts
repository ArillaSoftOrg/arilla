import { Platform } from "react-native";
import { playSound } from "./sound";

/**
 * Etkileşim sesleri (seviye sabit: %50).
 * - Favoriye eklendi: C · Happy Touch (`scripts/make-ui-sounds.py`), kalp animasyonuyla eşgüdümlü. Favoriden çıkarma sessizdir.
 * - Dikte açılış/kapanış: Android'de sistemin konuşma tanıyıcısı (Google) kendi kısa açılış/kapanış sesini zaten çalar;
 *   uygulama ikinci bir ses ÇALMAZ. iOS'ta konuşma tanıma ses çıkarmadığı için kısa, sade özgün sesler çalınır.
 */
const VOLUME = 0.5;

export function playFavoriteAdded() {
  playSound("favorite-add", VOLUME);
}

export type DictationSound = "start" | "end";

/** Dikte açılış/kapanış sesi: yalnız iOS'ta çalar (Android'de sistem çalar). */
export function playDictationSound(kind: DictationSound) {
  if (Platform.OS !== "ios") return;
  playSound(kind === "start" ? "dictation-start" : "dictation-end", VOLUME);
}
