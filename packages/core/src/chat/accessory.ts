/**
 * Başlık, sorulan ürünün KENDİSİ mi yoksa onun için satılan bir parça/aksesuar mı (saf; karar 0273).
 * Katalog başlıkları çok dillidir (TR, EN, ES, PT, FR, DE, IT, RU). Üç ayrı işaret vardır:
 * parça adı, "... için" kalıbı ve aynı ailenin birkaç modelini sayan uyumluluk listesi.
 */

/** Aksansız, küçük harf: "Batería" → "bateria", "Bürste" → "burste", "щётка" → "щетка". */
export const foldTitle = (text: string): string =>
  text.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i");

const word = (pattern: string) => new RegExp(`(?<![\\p{L}])(?:${pattern})(?![\\p{L}])`, "u");

/**
 * Parça ve aksesuar adları. "kablosuz süpürge", "şarj edilebilir", "5000 mAh batarya" gibi ürünün
 * KENDİ özelliğini anlatan sözcükler buraya girmez; yalnız parça adı olan biçimler girer.
 */
const PARTS = word(
  [
    // Türkçe
    "kilif\\p{L}*|ekran koruyucu|koruyucu cam|temperli|kordon\\p{L}*|aksesuar\\p{L}*|yedek",
    "aparat\\p{L}*|filtre\\p{L}*|firca\\p{L}*|(?:toz )?haznesi(?! kapasite)|baslig?i|basliklari",
    "sarj (?:aleti|cihazi|kablosu|adaptoru|istasyonu|unitesi|standi)|adaptoru?|kablosu|kablolari?",
    "uyumlu|askisi|tutucu|kaplama|sepeti|kalibi",
    // İngilizce
    "case|cover|protector|tempered|charger|charging (?:cable|dock|station)|adapter|cable|holder",
    "mount|replacement|spare|parts?|brush(?:es)?(?: head)?|filters?|accessor(?:y|ies)|compatible",
    "suitable|applicable|strap|sticker|skin|nozzle|hose|wand|attachment|roller|dust bin",
    // İspanyolca, Portekizce
    "cepillo|cabezal|repuesto|recambio|accesorios?|funda|cargador|boquilla|manguera|soporte|pieza",
    "escova|reposicao|acessorios?|capa|carregador|suporte|peca",
    // Fransızca, Almanca, İtalyanca
    "brosse|rechange|accessoires?|coque|etui|chargeur|tuyau",
    "burste|ersatz\\p{L}*|zubehor|hulle|ladegerat|duse|halterung|schlauch",
    "spazzola|ricambio|accessori|custodia|caricatore",
    // Rusça
    "щетка|насадка|фильтр\\p{L}*|чехол|запчаст\\p{L}*|аксессуар\\p{L}*|зарядное",
  ].join("|"),
);

/** "Dyson için", "for Dyson V15", "para aspiradora Dyson": sorulan ürün hedef, satılan başka şey. */
const FOR_WORDS = "for|para|pour|fur|per|dla|для";

/** Model kodu: harf + rakam ("v15", "s24", "hd9650"). */
const codes = (text: string): string[] =>
  text.match(/(?<![\p{L}\p{N}])\p{L}{1,3}\d{1,5}\p{L}?/gu) ?? [];
const family = (code: string) => /^\p{L}+/u.exec(code)?.[0] ?? "";

/**
 * Sorulan modelin ailesinden en az İKİ başka kod sayılıyorsa uyumluluk listesidir
 * ("V7 V8 V10 V11 V15"). Tek ek kod ürün adında olabilir.
 */
function compatibilityList(asked: string, title: string): boolean {
  return codes(asked).some((own) => {
    const others = new Set(
      codes(title).filter((code) => family(code) === family(own) && !code.startsWith(own)),
    );
    return others.size >= 2;
  });
}

function madeFor(asked: string, title: string): boolean {
  const model = codes(asked)[0] ?? asked.split(" ").at(-1) ?? "";
  if (model.length < 2) return false;
  const safe = model.replace(/[^\p{L}\p{N}]/gu, "");
  return (
    new RegExp(`(?<!\\p{L})(?:${FOR_WORDS})(?!\\p{L}).{0,48}(?<![\\p{L}\\p{N}])${safe}`, "u").test(
      title,
    ) ||
    new RegExp(
      `(?<![\\p{L}\\p{N}])${safe}.{0,24}(?<!\\p{L})(?:icin|ile uyumlu)(?!\\p{L})`,
      "u",
    ).test(title)
  );
}

/** Sorulan ad kendisi bir aksesuarsa ("S24 kılıf") parça adları elemez. */
export function isPartOrAccessory(asked: string, title: string): boolean {
  const wanted = foldTitle(asked);
  const offered = foldTitle(title);
  if (PARTS.test(wanted)) return false;
  return PARTS.test(offered) || madeFor(wanted, offered) || compatibilityList(wanted, offered);
}
