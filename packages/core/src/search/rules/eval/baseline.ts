/**
 * Bugunku korumanin (karar 0170/0197, kural seti oncesi) cift duzeyi tahmini. Karsilastirma tabani:
 * kural seti (0225) ayni cift setinde bununla olculur.
 *
 * - Metin yolu: `accessoryTitleDemotionPattern` basligin asil adina uyarsa `demote`;
 *   `productTitleExclusionPattern` (yalniz ses cihazi) uyarsa `exclude`.
 * - Anlamsal-yalniz yol: `queryWantsAccessory` degilse ve `looksLikeAccessory` ise aday ana listeye
 *   alinmaz; hybrid metin sonucunu asagi tasir. Ikisi de `demote` sayilir (urun elenmez).
 */
import { productTitleExclusionPattern } from "../../product-title-guard.ts";
import {
  accessoryTitleDemotionPattern,
  looksLikeAccessory,
  queryWantsAccessory,
} from "../../semantic/accessory-guard.ts";
import { foldForMatch } from "../../text-match.ts";
import { titleHead } from "../title-head.ts";
import type { ExpectedOutcome, PairCase } from "./cases.ts";
import type { PairPrediction } from "./metrics.ts";

export function baselineTextOutcome(query: string, title: string): ExpectedOutcome {
  const excluded = productTitleExclusionPattern(query);
  if (excluded) {
    const folded = foldForMatch(title);
    const at = folded.indexOf(" with ");
    if (new RegExp(excluded).test(at === -1 ? folded : folded.slice(0, at))) return "exclude";
  }
  const pattern = accessoryTitleDemotionPattern(query);
  if (pattern && new RegExp(pattern).test(titleHead(title))) return "demote";
  return "main";
}

/** Anlamsal-yalniz aday: reddedilirse `demote` sayilir (aday ana listeye girmez, elenmez de). */
export function baselineSemanticOutcome(query: string, title: string): ExpectedOutcome {
  return !queryWantsAccessory(query) && looksLikeAccessory(title) ? "demote" : "main";
}

export function predict(
  cases: readonly PairCase[],
  outcome: (query: string, title: string) => ExpectedOutcome,
): PairPrediction[] {
  return cases.map((c) => ({ id: c.id, predicted: outcome(c.query, c.title) }));
}
