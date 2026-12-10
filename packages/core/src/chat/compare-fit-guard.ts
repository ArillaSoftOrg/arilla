/**
 * Deterministik urun-uygunluk korumasi (v1.4). "Alinti dogru" ile "urun dogru" AYNI SEY DEGILDIR: "Laptop Cooling
 * Stand" basligindaki "Laptop" alintisi dogrudur ama urun laptop degildir. Koruma, model kanitindan BAGIMSIZ ve
 * kategoriden bagimsizdir (urun/marka yamasi yok); uc kural:
 *  1. aksesuar/parca adi: baslikta genel bir aksesuar/parca adi (kilif, stand, soguteucu, filtre...) varsa ve sorgunun
 *     kendisi aksesuar/parca aramiyorsa -> uygun degil;
 *  2. uyumluluk hedefi: sorgu sozcukleri yalniz "for / compatible with / uyumlu" isaretinden SONRA geciyorsa -> hedef, urun degil;
 *  3. model/kapasite belirteci: sorgudaki rakamli belirtecler (m3, 128gb, 35w, 1,18l) basliktaki belirteclerle birebir
 *     eslesmeli (karsilastirma sorgusunda taraflardan biri yeter); butce sayilari (TL) sayilmaz.
 * Koruma yalniz REDDEDER; bir urunu "dogru" yapmaz. Yalniz guvenli karsilastirma (karar 0268) kullanir.
 */
/** Türkçe katlama (küçük harf + ı/ş/ç/ğ/ö/ü -> ASCII); bağımlılıksız kalsın diye yerel. */
export function fold(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/\s+/g, " ")
    .trim();
}

/** Genel (dil-bagimli, kategori-bagimsiz) aksesuar/parca adlari; katlanmis, TAM belirtec eslesmesi. */
const ACCESSORY_NOUNS = new Set([
  "kilif",
  "kilifi",
  "case",
  "cases",
  "cover",
  "kapak",
  "canta",
  "cantasi",
  "bag",
  "bags",
  "sleeve",
  "pouch",
  "stand",
  "standi",
  "tutucu",
  "holder",
  "mount",
  "dock",
  "sogutucu",
  "cooling",
  "cooler",
  "koruyucu",
  "protector",
  "sticker",
  "etiket",
  "aparat",
  "filtre",
  "filtresi",
  "filter",
  "hepa",
  "batarya",
  "bataryasi",
  "yedek",
  "parca",
  "parcasi",
  "spare",
  "replacement",
  "pervane",
  "pervanesi",
  "aksesuar",
  "aksesuari",
  "accessory",
  "accessories",
  "sunger",
  "kordon",
  "kordonu",
  "strap",
  "tripod",
  "keycap",
  "keycaps",
  "feet",
  "skates",
  "pad",
  "mousepad",
]);

/** Yalniz ONEK isaretleri ("for X", "compatible with X"); Turkce "uyumlu" SONEKtir (hedef oncesinde) ve burada isaret sayilmaz. */
const COMPAT_MARKERS = new Set(["for", "compatible", "fits"]);
const COMPARE_RE =
  /(?<![\p{L}\d])(?:m[iıuü]|hangisi\p{L}*|fark\p{L}*|kar[sş][ıi]la[sş]t[ıi]r\p{L}*)(?![\p{L}\d])/iu;
const UNIT = "gb|tb|mb|lt|l|ml|w|watt|mah|hz|inc|cm|mm|kg";

export function normalize(text: string): string {
  let t = fold(text)
    .replace(/(\d)\s*(?:"|''|”|″)/g, "$1inc")
    .replace(/(\d),(\d)/g, "$1.$2");
  t = t.replace(new RegExp(`(\\d)\\s*(${UNIT})(?![a-z])`, "g"), "$1$2");
  t = t.replace(/(\d)(?:lt)(?![a-z])/g, "$1l").replace(/(\d)watt(?![a-z])/g, "$1w");
  return t;
}
export function tokens(text: string): string[] {
  return normalize(text)
    .split(/[^a-z0-9.]+/)
    .map((x) => x.replace(/^\.+|\.+$/g, ""))
    .filter(Boolean);
}
/** Basliktaki belirtecler + harf/rakam ayrimiyla bolunmus parcalar ("slim3" -> slim, 3). */
export function titleTokenSet(title: string): Set<string> {
  const set = new Set<string>();
  for (const t of tokens(title)) {
    set.add(t);
    for (const p of t.match(/[a-z]+|\d+(?:\.\d+)?/g) ?? []) set.add(p);
  }
  return set;
}
/** Sorguda butce ifadeleri ("30 bin tl alti", "500 tl") cikarilir. */
function stripBudget(q: string): string {
  return q.replace(
    /\d[\d.,]*\s*(?:bin\s*)?(?:tl|₺)(?:\s*(?:alt[ıi]nda|alt[ıi]|[uü]st[uü]|aras[ıi]))?/giu,
    " ",
  );
}

export function queryWantsAccessoryNoun(question: string): boolean {
  return tokens(question).some((t) => ACCESSORY_NOUNS.has(t));
}

export function fitGuard(question: string, fact: { title: string }): string | null {
  const title = fact.title;
  const qTokens = tokens(stripBudget(question));
  const tTokens = tokens(title);
  const tSet = titleTokenSet(title);
  const wantsAccessory = qTokens.some((t) => ACCESSORY_NOUNS.has(t));

  if (!wantsAccessory) {
    const noun = tTokens.find((t) => ACCESSORY_NOUNS.has(t));
    if (noun) return `accessory_noun:${noun}`;
    // Uyumluluk hedefi: sorgunun (rakamsiz) sozcukleri yalniz isaretten sonra geciyorsa.
    const mi = tTokens.findIndex((t) => COMPAT_MARKERS.has(t));
    if (mi > 0 || (mi === 0 && tTokens.length > 1)) {
      const words = qTokens.filter((t) => t.length >= 3 && !/\d/.test(t));
      const pos = words.map((w) =>
        tTokens.findIndex(
          (x) =>
            x === w || (Math.min(x.length, w.length) >= 4 && (x.startsWith(w) || w.startsWith(x))),
        ),
      );
      const found = pos.filter((p) => p >= 0);
      if (found.length > 0 && found.every((p) => p > mi)) return "compat_target";
    }
  }

  const need = qTokens.filter((t) => /\d/.test(t) && !/^\d+\.$/.test(t));
  if (need.length > 0) {
    // Birim yazilmamis kapasite ("512SSD", "8 Ram") bos sayiyla da eslesir (sayi + depolama/bellek birimi).
    const bare = (t: string) =>
      /^(?:\d+(?:\.\d+)?)(?:gb|tb|mb)$/.test(t) && tSet.has(t.replace(/[a-z]+$/, ""));
    const missing = need.filter((t) => !tSet.has(t) && !tTokens.includes(t) && !bare(t));
    // Karşılaştırma sorgusunda bir tarafın model belirteci diğer ürüne ZORUNLU koşul değildir: taraf başına
    // eşleştirme `chat/safe-compare.ts` içinde yapılır (her seçenek kendi belirteçleriyle).
    if (!COMPARE_RE.test(question) && missing.length > 0) {
      return `model_token:${missing[0]}`;
    }
  }
  return null;
}
