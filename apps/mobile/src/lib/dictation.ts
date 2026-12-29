/**
 * Sesle yazma (karar 0350): cihazın kendi konuşma tanıma hizmeti (Android SpeechRecognizer, iOS
 * SFSpeechRecognizer). Ses ManiCepte'ye gelmez; yalnız metin kutusuna yazar, kendisi göndermez.
 */
import {
  type ExpoSpeechRecognitionErrorCode,
  ExpoSpeechRecognitionModule as Speech,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking } from "react-native";
import { showDialog } from "../ui/dialog";

const SILENT: ExpoSpeechRecognitionErrorCode[] = ["aborted", "interrupted"];
const NO_SPEECH: ExpoSpeechRecognitionErrorCode[] = ["no-speech", "speech-timeout"];
const UNSUPPORTED: ExpoSpeechRecognitionErrorCode[] = [
  "service-not-allowed",
  "language-not-supported",
];

function unavailable() {
  showDialog(
    "Sesle yazma kullanılamıyor",
    "Bu cihazda Türkçe konuşma tanıma hizmeti bulunamadı. Mesajını yazarak gönderebilirsin.",
  );
}

export function useDictation(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  // Olaylar bütün uygulamaya gelir; yalnız dinlemeyi başlatan giriş alanı işler.
  const active = useRef(false);
  const prefix = useRef("");

  const finish = useCallback(() => {
    active.current = false;
    setListening(false);
  }, []);

  /** Dinlemeyi bırakır ve geç gelen sonucu yok sayar (gönderme, elle düzenleme, ekrandan çıkış). */
  const cancel = useCallback(() => {
    if (!active.current) return;
    finish();
    Speech.abort();
  }, [finish]);

  useSpeechRecognitionEvent("result", (event) => {
    const spoken = event.results[0]?.transcript.trim();
    if (active.current && spoken) onText(prefix.current + spoken);
  });
  useSpeechRecognitionEvent("end", finish);
  useSpeechRecognitionEvent("error", (event) => {
    if (!active.current) return;
    finish();
    if (SILENT.includes(event.error)) return;
    if (NO_SPEECH.includes(event.error)) {
      showDialog("Ses algılanmadı", "Mikrofona yeniden dokunup tekrar dene.");
    } else if (UNSUPPORTED.includes(event.error)) {
      unavailable();
    } else {
      showDialog("Ses metne dönüştürülemedi", "Bağlantını kontrol edip tekrar dene.");
    }
  });

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") cancel();
    });
    return () => {
      subscription.remove();
      cancel();
    };
  }, [cancel]);

  const start = useCallback(async (current: string) => {
    if (!Speech.isRecognitionAvailable()) return unavailable();
    // İzin yalnız burada, kullanıcı mikrofona dokununca istenir.
    const permission = await Speech.requestPermissionsAsync();
    if (!permission.granted) {
      showDialog("Mikrofon izni kapalı", "Sesle yazmak için ayarlardan mikrofon iznini aç.", [
        { text: "Vazgeç" },
        { text: "Ayarları aç", onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    prefix.current = current.trim() ? `${current.trim()} ` : "";
    active.current = true;
    setListening(true);
    Speech.start({ lang: "tr-TR", interimResults: true, maxAlternatives: 1 });
  }, []);

  /** Dinlemeyi bitirir; son sonuç yine metne yazılır. */
  const stop = useCallback(() => Speech.stop(), []);

  return { listening, start, stop, cancel };
}
