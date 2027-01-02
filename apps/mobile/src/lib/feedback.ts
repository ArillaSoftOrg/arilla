import { haptic } from "./haptics";
import { playDictationSound } from "./ui-sounds";

/**
 * Etkileşim geri bildirimleri (ses + haptik). Çağıranlar bunları yalnız İŞLEM BAŞARILI OLUNCA çağırır:
 * - favori eklendi: yalnız hafif haptik (ses yok)
 * - favori çıkarıldı: yalnız hafif haptik (ses yok)
 * - mikrofon açıldı / kapandı: hafif haptik; ses yalnız iOS'ta (Android'de sistem tanıyıcı kendi sesini çalar),
 *   bkz. `dictation.ts`
 */
export const feedback = {
  favoriteAdded() {
    haptic("on");
  },
  /** Yanıt tamamlandı: yalnız hafif haptik (ses yok). */
  answerDone() {
    haptic("tap");
  },
  favoriteRemoved() {
    haptic("off");
  },
  micOn() {
    haptic("tap");
    playDictationSound("start");
  },
  micOff() {
    haptic("release");
    playDictationSound("end");
  },
};
