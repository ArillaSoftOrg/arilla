import { playSound } from "./sound";

/**
 * "Yapay zekâ yanıtı tamamlandı" sesi: A · Soft Tok (`scripts/make-ui-sounds.py`), %50 seviyede.
 * Yalnız yanıt tamamen hazır olduğunda bir kez çalınır (bkz. `answer-sound.ts` ve sohbet ekranı);
 * mesaj gönderilirken ses çalınmaz.
 */
const VOLUME = 0.5;

export function playAiDone() {
  playSound("ai-done", VOLUME);
}
