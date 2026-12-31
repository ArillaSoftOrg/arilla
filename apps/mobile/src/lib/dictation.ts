/**
 * Sesle yazma (karar 0350): cihazın kendi konuşma tanıma hizmeti (Android SpeechRecognizer, iOS
 * SFSpeechRecognizer). Ses ManiCepte'ye gelmez; yalnız metin kutusuna yazar, kendisi göndermez.
 *
 * Geri bildirim (haptik + iOS'ta ses, `feedback.ts`):
 * - Android: sistemin konuşma tanıyıcısı (Google) kendi kısa açılış/kapanış sesini zaten çalar; uygulama ikinci bir
 *   ses çalmaz, yalnız hafif haptik verir. Kayıt başlatma GECİKMEZ: açılış sesi için beklenmez.
 * - iOS: konuşma tanıma ses çıkarmaz; kısa (≈0,2 sn) özgün açılış sesi tanıma başlatılırken AYNI ANDA çalınır
 *   (tanıma motoru ısınırken biter; kayıt gecikmez, ilk kelime kaybolmaz). Kapanış sesi kayıt bittikten sonra çalar.
 * - Açılış geri bildirimi izin verildi ve hizmet kullanılabilir olduktan SONRA verilir; izin reddedilirse ya da hizmet
 *   yoksa hiç verilmez. Kapanış: kayıt gerçekten başlamış ve normal bitmişse (kullanıcı durdurdu, sessizlikle doğal
 *   bitti ya da konuşma gelmedi). İptalde (gönderme, elle düzenleme, ekrandan çıkış, arka plan) ve gerçek hatada
 *   (bağlantı, hizmet yok) verilmez.
 * - Tanıma başlayınca (`start` olayı) ve kayıt sürerken hiçbir uygulama sesi başlatılmaz (`setRecording`).
 */
import {
  type ExpoSpeechRecognitionErrorCode,
  ExpoSpeechRecognitionModule as Speech,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking } from "react-native";
import { showDialog } from "../ui/dialog";
import { feedback } from "./feedback";
import { setRecording } from "./sound";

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
  /** Tanıma hizmeti gerçekten başladı ("start" olayı geldi). */
  const started = useRef(false);
  /** Tanıma hizmeti çağrıldı (açılış sesi beklemesi bitti). */
  const requested = useRef(false);
  const failed = useRef(false);
  const prefix = useRef("");

  const finish = useCallback(() => {
    active.current = false;
    started.current = false;
    requested.current = false;
    setRecording(false);
    setListening(false);
  }, []);

  /** Dinlemeyi bırakır ve geç gelen sonucu yok sayar (gönderme, elle düzenleme, ekrandan çıkış). Ses çalmaz. */
  const cancel = useCallback(() => {
    if (!active.current) return;
    const wasRequested = requested.current;
    finish();
    if (wasRequested) Speech.abort();
  }, [finish]);

  useSpeechRecognitionEvent("start", () => {
    if (!active.current) return;
    started.current = true;
    setRecording(true);
  });
  useSpeechRecognitionEvent("result", (event) => {
    const spoken = event.results[0]?.transcript.trim();
    if (active.current && spoken) onText(prefix.current + spoken);
  });
  useSpeechRecognitionEvent("end", () => {
    // Kayıt gerçekten bitti: önce kayıt korumasını kaldır, sonra kapanış geri bildirimi.
    const normal = active.current && started.current && !failed.current;
    finish();
    if (normal) feedback.micOff();
  });
  useSpeechRecognitionEvent("error", (event) => {
    if (!active.current) return;
    failed.current = true;
    // Kayıt gerçekten başladıysa ve yalnız konuşma gelmediyse kayıt normal kapanmıştır: kapanış geri bildirimi çalar.
    const closedNormally = started.current && NO_SPEECH.includes(event.error);
    finish();
    if (SILENT.includes(event.error)) return;
    if (NO_SPEECH.includes(event.error)) {
      if (closedNormally) feedback.micOff();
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
    failed.current = false;
    started.current = false;
    requested.current = true;
    active.current = true;
    setListening(true);
    // İzin ve hizmet tamam: açılış geri bildirimi (haptik; iOS'ta ses) ve tanıma AYNI ANDA başlar, bekleme yok.
    feedback.micOn();
    Speech.start({ lang: "tr-TR", interimResults: true, maxAlternatives: 1 });
  }, []);

  /** Dinlemeyi bitirir; son sonuç yine metne yazılır. */
  const stop = useCallback(() => Speech.stop(), []);

  return { listening, start, stop, cancel };
}
