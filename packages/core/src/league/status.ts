/**
 * Lig durum metni (saf). Bugun kullanilmis haklar dusulur; hafta sonuna kadar erisilemeyecek
 * hedef tamamlanabilir gibi gosterilmez. Web ve mobil ayni metni alir.
 */
import { dailyLpCap, type LeagueRules, TOP_LEAGUE, tierOf } from "./rules.ts";

export interface StatusInput {
  league: number;
  lp: number;
  activeDays: number;
  /** Bugun kazanilan LP. */
  todayLp: number;
  todayActive: boolean;
  /** Bugunden sonraki gun sayisi (hafta icinde). */
  futureDays: number;
}

export interface LeagueStatus {
  tone: "start" | "risk" | "kept" | "ready" | "closed";
  message: string;
  /** Gunluk tavan dolduysa ek satir. */
  note: string | null;
}

export function leagueStatus(rules: LeagueRules, input: StatusInput): LeagueStatus {
  const tier = tierOf(rules, input.league);
  const cap = dailyLpCap(rules);
  const note =
    input.todayLp >= cap ? `Bugünkü ${cap} LP'yi tamamladın. Yeni görevler yarın açılacak.` : null;
  const out = (tone: LeagueStatus["tone"], message: string): LeagueStatus => ({
    tone,
    message,
    note,
  });

  const maxLp = input.lp + (cap - input.todayLp) + cap * input.futureDays;
  const maxDays = input.activeDays + (input.todayActive ? 0 : 1) + input.futureDays;
  const lpLeft = (target: number) => Math.max(0, target - input.lp);

  if (input.league === TOP_LEAGUE) {
    if (input.lp < tier.keepLp) {
      return maxLp >= tier.keepLp
        ? out("risk", `${tier.name} ligini korumak için ${lpLeft(tier.keepLp)} LP kaldı.`)
        : out("closed", "Bu hafta koruma hedefi artık tamamlanamıyor. Rozetlerin korunur.");
    }
    if (input.lp >= rules.peak.lp && input.activeDays >= rules.peak.days) {
      return out("ready", "Zirve haftasını tamamladın.");
    }
    return maxLp >= rules.peak.lp && maxDays >= rules.peak.days
      ? out(
          "kept",
          `${tier.name} ligini korudun. Bu hafta ${rules.peak.lp} LP ve ${rules.peak.days} aktif günle Zirve haftası kazanabilirsin.`,
        )
      : out("kept", `${tier.name} ligini korudun.`);
  }

  const promoteLp = tier.promoteLp ?? 0;
  const promoteDays = tier.promoteDays ?? 0;
  const next = tierOf(rules, input.league + 1).name;
  const missingLp = lpLeft(promoteLp);
  const missingDays = Math.max(0, promoteDays - input.activeDays);
  if (missingLp === 0 && missingDays === 0) {
    return out("ready", `Koşulları tamamladın. Pazartesi ${next} ligine geçeceksin.`);
  }
  const canPromote = maxLp >= promoteLp && maxDays >= promoteDays;

  if (input.league > 0 && input.lp < tier.keepLp) {
    return maxLp >= tier.keepLp
      ? out("risk", `${tier.name} ligini korumak için ${lpLeft(tier.keepLp)} LP kaldı.`)
      : out("closed", "Bu hafta koruma hedefi artık tamamlanamıyor. Rozetlerin korunur.");
  }
  if (!canPromote) {
    return out(
      "closed",
      input.league === 0
        ? "Bu hafta yükselme hedefi artık tamamlanamıyor. Yeni hafta pazartesi başlıyor."
        : "Ligini korudun. Bu hafta yükselme hedefi artık tamamlanamıyor.",
    );
  }
  if (input.league === 0 && input.lp === 0) {
    return out("start", `İlk araştırmanı tamamlayarak ${rules.lp.research1} LP kazanabilirsin.`);
  }
  const tone = input.league === 0 ? "start" : "kept";
  const lead = input.league === 0 ? "" : "Ligini korudun. ";
  if (missingLp === 0) {
    return out(tone, `Puanın yeterli. ${missingDays} farklı günde daha araştırma yap.`);
  }
  if (missingDays === 0) {
    return out(tone, `Aktif gün hedefin tamamlandı. Yükselmek için ${missingLp} LP kaldı.`);
  }
  return out(tone, `${lead}${next} için ${missingLp} LP ve ${missingDays} aktif gün kaldı.`);
}
