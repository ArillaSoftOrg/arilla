/**
 * Soru seceneklerinin kaynagi ve guveni (karar 0283). Saf; kategori adi yoktur.
 *
 * Katalogdan turetilen fiyat bandi, katalogda ne varsa onu yansitir (kirli ya da dar bir kategori
 * profili gercek pazar bandini temsil etmeyebilir). Bu yuzden model, pazar bilgisiyle TL bandi
 * onerebilir; onerisi burada dogrulanir. Model bandi gecerliyse katalog bandina ustundur.
 */
import type { ClarifyQuestion } from "../chat/contract.ts";
import type { FacetProfileView } from "./policy.ts";

export interface BudgetTrust {
  trusted: boolean;
  reason: "ok" | "small_sample" | "narrow_spread" | "extreme_spread" | "no_prices";
}

/** Katalog yuzdeliklerinden bant uretmek icin asgari iclik; anlamsal kirlilik yine de saptanamaz. */
export function budgetTrust(profile: FacetProfileView): BudgetTrust {
  const { priceP10: low, priceP25: q1, priceP75: q3, priceP90: high } = profile;
  if (low === null || q1 === null || q3 === null || high === null || low <= 0) {
    return { trusted: false, reason: "no_prices" };
  }
  if (profile.productCount < 500) return { trusted: false, reason: "small_sample" };
  if (high / low < 4 || q3 / q1 < 1.5) return { trusted: false, reason: "narrow_spread" };
  // 200x ustu yayilim genellikle farkli urun siniflarinin karisimidir: bantlar anlamsiz kalir.
  if (high / low > 200) return { trusted: false, reason: "extreme_spread" };
  return { trusted: true, reason: "ok" };
}

/** "20.000", "20 bin", "20bin", "1,5 milyon", "20k" gibi tutarlari TL olarak ayiklar. */
export function amountsIn(label: string): number[] {
  const out: number[] = [];
  const pattern = /(\d{1,3}(?:\.\d{3})+|\d+(?:,\d+)?)\s*(bin|milyon|k)?/giu;
  for (const match of label.matchAll(pattern)) {
    const raw = (match[1] ?? "").replace(/\./g, "").replace(",", ".");
    const base = Number(raw);
    if (!Number.isFinite(base)) continue;
    const unit = (match[2] ?? "").toLowerCase();
    out.push(
      unit === "milyon" ? base * 1_000_000 : unit === "bin" || unit === "k" ? base * 1000 : base,
    );
  }
  return out;
}

/**
 * Modelin onerdigi butce sorusu makul mu: en az uc secenek ("fark etmez" haric), her birinde tutar
 * var, ilk tutarlar artan ve en kucuk/en buyuk fark belirgin. Gecersizse sorulmaz.
 */
export function isSaneBudgetQuestion(question: ClarifyQuestion): boolean {
  const bands = question.options.filter((option) => option.any !== true);
  if (bands.length < 3) return false;
  const firsts: number[] = [];
  for (const option of bands) {
    const first = amountsIn(option.label)[0];
    if (first === undefined || first <= 0) return false;
    firsts.push(first);
  }
  for (let i = 1; i < firsts.length; i++) {
    if ((firsts[i] as number) < (firsts[i - 1] as number)) return false;
  }
  const min = Math.min(...firsts);
  const max = Math.max(...firsts);
  return max / min >= 1.5;
}
