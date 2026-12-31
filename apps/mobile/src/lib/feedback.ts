import { haptic } from "./haptics";
import { playDictationSound, playFavoriteAdded } from "./ui-sounds";

/**
 * Etkileşim geri bildirimleri (ses + haptik). Çağıranlar bunları yalnız İŞLEM BAŞARILI OLUNCA çağırır:
 * - favori eklendi: pozitif ses + hafif haptik
 * - favori çıkarıldı: yalnız hafif haptik (ses yok)
 * - mikrofon açıldı / kapandı: hafif haptik; ses yalnız iOS'ta (Android'de sistem tanıyıcı kendi sesini çalar),
 *   bkz. `dictation.ts`
 */
export const feedback = {
  favoriteAdded() {
    haptic("on");
    playFavoriteAdded();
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
