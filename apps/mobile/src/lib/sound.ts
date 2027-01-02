import { type AudioPlayer, createAudioPlayer, setAudioModeAsync } from "expo-audio";

/**
 * Uygulama sesleri için ortak altyapı (expo-audio). Sesler `SOUND_SOURCES` kaydındadır; yeni ses = yeni kayıt.
 *
 * Kurallar:
 * - Önceden yükleme: sesler uygulama açılırken bir kez yüklenir (`preloadSounds`); çalma anında dosya okunmaz,
 *   çalma çağrısı beklemez/geciktirmez (`playSound` eşzamanlıdır).
 * - Sessiz mod/zil: `playsInSilentMode: false` → iOS'ta sessiz anahtarını, Android'de sessiz/titreşim zil
 *   modunu izler (sessizken ses çalmaz).
 * - Ses odağı: `mixWithOthers` → kullanıcının müziğini kesmez ve kısmaz (Android'de odak istenmez).
 * - Üst üste binme yok: yeni bir ses başlarken çalan ses durdurulur ve başa sarılır; her ses bitince kendiliğinden
 *   başa sarılır (duraklatıp sararak; duraklatmadan sarmak çalmayı yeniden başlatır).
 * - Kayıt koruması: konuşma tanıma gerçekten başladıktan sonra (`setRecording(true)`) ve kayıt sürerken hiçbir uygulama
 *   sesi başlatılmaz; böylece kendi efektlerimiz konuşma tanımaya karışmaz. Kayıt bitince (`setRecording(false)`)
 *   sesler yeniden çalınabilir. Çalmakta olan kısa açılış sesi kesilmez.
 * - Kullanıcı tercihi: Ayarlar > Sesler kapalıysa (`setSoundsEnabled(false)`) hiçbir ses çalmaz; titreşim bundan bağımsızdır (`haptics.ts`, ayrı "Titreşim" tercihi).
 * - Ses isteğe bağlıdır: yükleme/çalma hatası uygulamayı etkilemez.
 */
export const SOUND_SOURCES = {
  "ai-done": require("../../assets/sounds/ai-done.wav"),
  // Favoriye eklendi: C · Happy Touch (200–300 ms), kalp animasyonuyla eşgüdümlü.
  "favorite-add": require("../../assets/sounds/favorite-add.wav"),
  // Yalnız iOS dikte açılış/kapanışı: iOS konuşma tanıma kendi ses çıkarmaz. Android'de sistem tanıyıcının sesi çalar.
  "dictation-start": require("../../assets/sounds/dictation-start.wav"),
  "dictation-end": require("../../assets/sounds/dictation-end.wav"),
} as const satisfies Record<string, number>;

export type SoundId = keyof typeof SOUND_SOURCES;

const players: Partial<Record<SoundId, AudioPlayer>> = {};
let recording = false;
let enabled = true;

/** "Sesler" tercihi. Kapalıyken hiçbir uygulama sesi çalmaz (haptik etkilenmez); kapatınca çalan ses de durur. */
export function setSoundsEnabled(on: boolean) {
  enabled = on;
  if (!on) stopSounds();
}

export function soundsEnabled() {
  return enabled;
}

/** Mikrofon kaydı başladığında/bittiğinde çağrılır; kayıt sürerken ses çalınmaz. */
export function setRecording(active: boolean) {
  recording = active;
}
let loading: Promise<void> | null = null;

/** Tüm sesleri önceden hazırlar; birden çok kez çağrılabilir. */
export function preloadSounds(): Promise<void> {
  loading ??= (async () => {
    try {
      await setAudioModeAsync({
        playsInSilentMode: false,
        interruptionMode: "mixWithOthers",
        shouldPlayInBackground: false,
        allowsRecording: false,
      });
      for (const id of Object.keys(SOUND_SOURCES) as SoundId[]) {
        const player = createAudioPlayer(SOUND_SOURCES[id]);
        player.addListener("playbackStatusUpdate", (status) => {
          if (!status.didJustFinish) return;
          player.pause();
          void player.seekTo(0);
        });
        players[id] = player;
      }
    } catch {
      // Ses isteğe bağlıdır; yüklenemezse sessiz devam edilir.
    }
  })();
  return loading;
}

/** Çalan tüm sesleri durdurur ve başa sarar. */
export function stopSounds() {
  for (const player of Object.values(players)) {
    if (player.playing) player.pause();
    if (player.currentTime > 0.01) void player.seekTo(0);
  }
}

/** Sesi hemen çalar (önce çalanı durdurur). `volume`: 0–1. Yüklenmediyse sessizce atlar. */
export function playSound(id: SoundId, volume = 1) {
  const player = players[id];
  if (!player || recording || !enabled) return;
  try {
    stopSounds();
    player.volume = volume;
    if (player.currentTime > 0.01) void player.seekTo(0).then(() => player.play());
    else player.play();
  } catch {
    // Ses isteğe bağlıdır.
  }
}
