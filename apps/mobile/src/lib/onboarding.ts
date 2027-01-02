/** Tanıtım (onboarding) durumu: yalnız ilk açılışta gösterilir, tamamlanma/atlama kalıcıdır. */
import { prefs } from "./prefs";

/**
 * Bildirim altyapısı (push) hazır değil; ayrı çalışmada geliştiriliyor. `false` iken tanıtımdaki
 * bildirim adımı yalnızca tasarım önizlemesidir: gerçek izin istenmez, ekranda bu açıkça yazar.
 */
export const PUSH_READY = false;

/**
 * Tanıtımın görsel tasarımı. `dupe`: referans videoya göre yeni tasarım (varsayılan). `minimal`: bir önceki
 * sade tasarım, `classic`: ilk tasarım (kartlı). Geri dönmek için bu sabiti ya da
 * `EXPO_PUBLIC_ONBOARDING_DESIGN=minimal|classic` kullan.
 */
export type OnboardingDesign = "dupe" | "minimal" | "classic";
const DESIGN = process.env.EXPO_PUBLIC_ONBOARDING_DESIGN;
export const ONBOARDING_DESIGN: OnboardingDesign =
  DESIGN === "classic" || DESIGN === "minimal" ? DESIGN : "dupe";

/** Geliştirme: `EXPO_PUBLIC_ONBOARDING_ALWAYS=1` ile her açılışta tanıtım gösterilir. */
export const ONBOARDING_ALWAYS = __DEV__ && process.env.EXPO_PUBLIC_ONBOARDING_ALWAYS === "1";

/**
 * Tanıtım gösterilsin mi? Yeni kurulumda evet. Tanıtımdan önceki sürümün karşılama ekranını görmüş
 * (`welcomed`) cihazlarda tekrar gösterilmez. Okunamazsa uygulamayı bekletmez.
 */
export async function shouldShowOnboarding(): Promise<boolean> {
  if (ONBOARDING_ALWAYS) return true;
  try {
    const [welcomed, onboarded] = await Promise.all([prefs.welcomed(), prefs.onboarded()]);
    return !welcomed && onboarded === null;
  } catch {
    return false;
  }
}

export async function finishOnboarding(result: "done" | "skipped"): Promise<void> {
  try {
    await Promise.all([prefs.setOnboarded(result), prefs.setWelcomed()]);
  } catch {
    // Kalıcı yazılamazsa bu oturumda yine kapanır; bir sonraki açılışta yeniden gösterilebilir.
  }
}

/* ---- Geçici geliştirme mekanizması: tanıtımı yeniden başlat ---- */

const listeners = new Set<() => void>();

export function onReplayOnboarding(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Yalnız geliştirme derlemesinde: kalıcı durumu siler ve tanıtımı hemen yeniden başlatır. */
export async function replayOnboarding(): Promise<void> {
  if (!__DEV__) return;
  await prefs.clearOnboarded().catch(() => {});
  for (const listener of listeners) listener();
}
