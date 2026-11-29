/**
 * Basligin "asil adi" (karar 0197, 0225): `text-match.ts::accessoryHeadExpr` SQL ifadesinin TS karsiligi.
 *
 * "+" ve " with " sonrasi (kutu icerigi) atilir; "hediyeli" ifadeleri ve -li/-siz ekli aksesuar sozcukleri
 * ("kilifli", "sarjli") silinir. Aksesuar/negatif kural desenleri yalniz bu ifadeye uygulanir; boylece metin
 * yolu (SQL) ile anlamsal/hybrid yolu (TS) AYNI basligi AYNI bicimde gorur. Esdegerlik entegrasyon testiyle
 * (`title-head.integration.test.ts`) gercek PostgreSQL'e karsi denetlenir. POSIX en uzun eslesmeyi, JS ilk
 * alternatifi secer: alternatifler uzundan kisaya siralidir.
 */
import { foldForMatch } from "../text-match.ts";

const PLUS = /[\s]*[+][\s]*/g;
const GIFT_OR_ADJECTIVAL =
  /([a-z0-9]+ ){0,2}(hediyesi|hediyeli|hediye)( [a-z0-9]+){0,2}|(kilif|kablo|adaptor|sarj|aksesuar|koruyucu|tutucu|aski)(li|lu|siz|suz)($|[^a-z0-9])/g;

/** Katlanmis basligin asil adi (SQL `accessoryHeadExpr` ile ayni sonuc). */
export function titleHead(title: string): string {
  const folded = foldForMatch(title).replace(PLUS, " with ");
  const at = folded.indexOf(" with ");
  const head = at === -1 ? folded : folded.slice(0, at);
  return head.replace(GIFT_OR_ADJECTIVAL, " ");
}
