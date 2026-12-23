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
/**
 * Karar 0298: tek harflik satici kodu ("D+New ...", "s+CPU ...", "N+ New ...") ve "CPU+GPU" kutu icerigi
 * ayraci DEGILDIR; " with " kesmesinden once bosluga doner. "15+Kilif" bugunku gibi kesilir.
 */
const SELLER_PREFIX_PLUS = /(^|[^a-z0-9])([a-z])[+]/g;
const CPU_PLUS_GPU = /cpu[\s]*[+][\s]*gpu/g;
const GIFT_OR_ADJECTIVAL =
  /([a-z0-9]+ ){0,2}(hediyesi|hediyeli|hediye)( [a-z0-9]+){0,2}|(kilif|kablo|adaptor|sarj|aksesuar|koruyucu|tutucu|aski)(li|lu|siz|suz)($|[^a-z0-9])/g;
/**
 * "compatible with <cihaz>" kutu icerigi DEGIL, uyumluluk hedefidir (karar 0295): " with " kesmesinden once
 * "compatible for" olur. Yalniz cihaz adi izliyorsa: "compatible with charger" bugunku gibi kesilir.
 */
const COMPATIBLE_DEVICE =
  /compatible with (([a-z0-9]+[^a-z0-9]+){0,3}(iphone|ipad|phone|smartphone|apple))/g;

/** Katlanmis basligin asil adi (SQL `accessoryHeadExpr` ile ayni sonuc). */
export function titleHead(title: string): string {
  const folded = foldForMatch(title)
    .replace(SELLER_PREFIX_PLUS, "$1$2 ")
    .replace(CPU_PLUS_GPU, "cpu gpu")
    .replace(PLUS, " with ")
    .replace(COMPATIBLE_DEVICE, "compatible for $1");
  const at = folded.indexOf(" with ");
  const head = at === -1 ? folded : folded.slice(0, at);
  return head.replace(GIFT_OR_ADJECTIVAL, " ");
}

/**
 * Kural asil adi (karar 0225): `titleHead` + kural setindeki Turkce sinif govdelerinin sifat bicimleri
 * ("filtreli", "fircasiz", "kordonlu") silinir; ozellik sozu aksesuar sayilmaz. Desen kural setinden
 * derlenir (`ruleHeadStripPattern`); SQL karsiligi `rules/sql.ts::ruleHeadExpr`.
 */
export function ruleHead(title: string, stripPattern: string | null): string {
  const head = titleHead(title);
  return stripPattern === null ? head : head.replace(new RegExp(stripPattern, "g"), " ");
}

/**
 * "Kutu icerigi" sozu: "... lens koruyucu dahil" ana urunun yanindakini anlatir. En fazla iki onceki
 * belirtec silinir ("telefon kilifi ekran koruyucu dahil" -> "kilifi" kalir). "set" istisna DEGIL.
 */
const INCLUDED_PHRASE = "([a-z0-9]+[^a-z0-9]+){0,2}(dahil|dahildir|included)($|[^a-z0-9])";

/**
 * "Fotograf makinesi lens kit": kit lensi makinenin kutu icerigidir, ayri lens aksesuari degil. Yalniz
 * makine sozunu hemen izleyen "lens kit" silinir ("telefon lens kit" aksesuar kalir).
 */
const KIT_LENS = "(makine|makina)[a-z]*[^a-z0-9]+(lens|objektif)[^a-z0-9]+(kit|kitli)($|[^a-z0-9])";

/**
 * Karar 0295: kapasiteli cihaz basliginda "kutu icerigi ..." satis paketini anlatir, sondaki parcalar
 * urun degildir. Kapasite sarti: "iPhone kutu icinden cikan sarj kablosu" aksesuar kalir.
 */
const BOX_CONTENTS =
  "[0-9]+[^a-z0-9]*(gb|tb)([^a-z0-9]+[a-z0-9]+){0,4}[^a-z0-9]+kutu[^a-z0-9]+(icerigi|icinde[a-z]*)([^a-z0-9].*)?$";

const INCLUDED = `${INCLUDED_PHRASE}|${KIT_LENS}|${BOX_CONTENTS}`;

/**
 * Sifat bicimi silme deseni: govdeler uzundan kisaya (POSIX en uzun / JS ilk alternatif farki olmasin).
 * Sol sinir YOK: ardisik iki sifat ("filtreli fircasiz") tek geciste silinsin (sinir tuketilmez).
 */
export function ruleHeadStripPattern(stems: readonly string[]): string | null {
  const unique = [...new Set(stems.filter((s) => /^[a-z]{3,}$/.test(s)))].sort(
    (a, b) => b.length - a.length || a.localeCompare(b),
  );
  if (unique.length === 0) return INCLUDED;
  return `${INCLUDED}|(${unique.join("|")})[a-z]*(li|lu|siz|suz)($|[^a-z0-9])`;
}
