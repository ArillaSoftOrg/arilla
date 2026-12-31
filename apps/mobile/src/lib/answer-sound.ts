/**
 * Tamamlanma sesinin çalma kuralı (saf işlev; bileşen dışında sınanır).
 *
 * Yalnız TAZE bir yanıt başarıyla geldiğinde ("answered") ve tamamen göründüğünde (metin açıldı, kartlar geldi),
 * sohbet ekranı odaktayken ve uygulama öndeyken çalar. Kural, yanıtın göründüğü ANDA değerlendirilir.
 * Çalmaz: sohbet geçmişi açıldığında (beklenen yanıt yoksa ses kurulmaz), hata/zaman aşımında, ekran kapanıp
 * iptal edilmişse, ekran odakta değilse ya da uygulama arka plandaysa. Mesaj gönderilirken ses çalmaz.
 */
export type AnswerOutcome = "answered" | "model_error" | "timeout";

export function shouldPlayAnswerSound(input: {
  outcome: AnswerOutcome;
  aborted: boolean;
  focused: boolean;
  appState: string;
}): boolean {
  return (
    input.outcome === "answered" && !input.aborted && input.focused && input.appState === "active"
  );
}
