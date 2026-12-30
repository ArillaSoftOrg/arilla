import { reportError } from "@arilla/core/errors";

/**
 * Yakalanmamis sunucu hatalarini siniflar ve guvenli loglar (karar 0104).
 * Next'in `digest`'i referans kimligi olur: kullanicinin hata ekraninda
 * gordugu kod ile bu log satiri eslesir. Yalnizca rota KALIBI (`routePath`)
 * yazilir; gercek yol ve sorgu (kisisel veri icerebilir) yazilmaz.
 */
export function onRequestError(
  error: unknown,
  _request: unknown,
  context: { routePath?: string; routeType?: string },
): void {
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? String((error as { digest?: unknown }).digest ?? "")
      : "";
  reportError(error, {
    surface: `${context.routeType ?? "route"}:${context.routePath ?? "?"}`,
    ...(digest ? { digest } : {}),
  });
}

/**
 * Sunucu acilisi (Node calisma zamani): Gemini maliyet kurunu veritabanindaki TARIHLI TCMB kurundan besler
 * (`llm/cost-fx.ts`; `LLM_COST_TRY_PER_USD` tanimliysa o kazanir). Kur yardimcidir: hata acilisi ENGELLEMEZ ve kur
 * bulunamazsa maliyet "fiyatlanmamis" kalir (kur uydurulmaz).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const [{ startLlmCostFxRefresh }, { getDatabase }] = await Promise.all([
      import("@arilla/core/llm-cost-fx"),
      import("@arilla/db"),
    ]);
    startLlmCostFxRefresh(getDatabase());
  } catch {
    // Ortam (veritabani) hazir degilse sessizce atlanir; maliyet yazimi kendi yolunda "fiyatlanmamis" der.
  }
  try {
    const [{ recordMpPauses }, { getDatabase }] = await Promise.all([
      import("@arilla/core"),
      import("@arilla/db"),
    ]);
    // ManiPuan bayraklari yalniz yeniden baslatmayla degisir: kazanim disi aralik burada isaretlenir.
    await recordMpPauses(getDatabase());
  } catch {
    // Tablo ya da veritabani hazir degilse acilis engellenmez; uye yoksa isaretlenecek aralik da yoktur.
  }
}
