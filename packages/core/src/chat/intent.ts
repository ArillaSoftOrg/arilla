/**
 * Arama niyeti: yama birlestirme, saklanan niyetin dogrulanmasi ve arayuz
 * etiketleri (docs/decisions/0074). Saf fonksiyonlar; DB, ag, model yok.
 *
 * Birlestirme sunucudadir ve deterministiktir: model "onceki niyeti koru, sunu
 * degistir" yamasi dondurur, sonucu burasi hesaplar. Boylece "daha ucuz",
 * "siyah olsun", "Nike olsun", "2500 TL altı" onceki aramayi sifirlamaz.
 */
import {
  CARRY_FILTERS_VALUE,
  type CarryableField,
  CHAT_LIMITS,
  type ClarifyQuestion,
  cleanText,
  FRESH_SEARCH_VALUE,
  type IntentRelation,
  type ModelTurn,
  REMOVABLE_FIELDS,
  type RemovableField,
  type SearchIntent,
  type SearchIntentPatch,
} from "./contract.ts";

export function emptyIntent(query: string): SearchIntent {
  return {
    query,
    category: null,
    brand: null,
    excludeBrands: [],
    colors: [],
    size: null,
    priceMin: null,
    priceMax: null,
    attributes: {},
    sort: null,
  };
}

function clearField(intent: SearchIntent, field: RemovableField): void {
  switch (field) {
    case "category":
    case "brand":
    case "size":
    case "priceMin":
    case "priceMax":
    case "sort":
      intent[field] = null;
      return;
    case "excludeBrands":
    case "colors":
      intent[field] = [];
      return;
    case "attributes":
      intent.attributes = {};
      return;
  }
}

/**
 * Yamanin etkin iliskisi (karar 0199). `relation` yoksa eski sozlesme: `reset` bagimsiz yeni
 * arama, aksi halde daraltma. `new_related` acikca verildiyse `reset` onu bagimsiza cevirmez.
 */
export function effectiveRelation(patch: SearchIntentPatch): IntentRelation {
  if (patch.relation === "new_related") return "new_related";
  if (patch.reset || patch.relation === "new_independent") return "new_independent";
  return "refine";
}

function carryField(next: SearchIntent, from: SearchIntent, field: CarryableField): void {
  switch (field) {
    case "brand":
    case "size":
    case "priceMin":
    case "priceMax":
    case "sort":
      next[field] = from[field] as never;
      return;
    case "excludeBrands":
    case "colors":
      next[field] = [...from[field]];
      return;
    case "attributes":
      next.attributes = { ...from.attributes };
      return;
  }
}

/** Niyette bu alan dolu mu? (`carry` yalnizca dolu alanlari tasiyabilir.) */
export function hasIntentField(intent: SearchIntent, field: CarryableField): boolean {
  switch (field) {
    case "excludeBrands":
    case "colors":
      return intent[field].length > 0;
    case "attributes":
      return Object.keys(intent.attributes).length > 0;
    default:
      return intent[field] !== null;
  }
}

/** Alt sinir ust siniri asarsa yamanin DOKUNMADIGI taraf dusurulur (yeni beyan kazanir). */
function reconcilePrices(intent: SearchIntent, patch: SearchIntentPatch): void {
  const { priceMin, priceMax } = intent;
  if (priceMin === null || priceMax === null || priceMin <= priceMax) return;
  if (patch.priceMax !== undefined && patch.priceMin === undefined) intent.priceMin = null;
  else if (patch.priceMin !== undefined && patch.priceMax === undefined) intent.priceMax = null;
  else intent.priceMin = null;
}

/**
 * `current` + `patch` -> yeni niyet. Sorgu metni yoksa (ilk arama ya da `reset`
 * ve yamada `query` yok) birlestirilemez: `null` doner, cagiran yedek yola gider.
 */
export function mergeSearchIntent(
  current: SearchIntent | null,
  patch: SearchIntentPatch,
): SearchIntent | null {
  const relation = effectiveRelation(patch);
  const base = relation !== "refine" || current === null ? null : current;
  const categoryChanged =
    base !== null &&
    patch.category !== undefined &&
    patch.category.toLowerCase() !== (base.category ?? "").toLowerCase();
  // Kategori degisti ama yeni sorgu gelmediyse eski sorgu artik gecersiz: yeni kategori sorgu olur.
  const query = (patch.query ?? (categoryChanged ? patch.category : base?.query))?.trim();
  if (!query) return null;

  const next: SearchIntent = base
    ? {
        ...base,
        excludeBrands: [...base.excludeBrands],
        colors: [...base.colors],
        attributes: { ...base.attributes },
      }
    : emptyIntent(query);
  next.query = query;

  // Karar 0199: iliskili yeni aramada yalnizca ACIKCA surdurulen (`carry`) eski kisitlar gelir;
  // asagida yamadaki yeni degerler bunlarin USTUNE yazilir (acik yeni deger eskisinden oncelikli).
  if (relation === "new_related" && current !== null) {
    for (const field of patch.carry ?? []) carryField(next, current, field);
  }

  // Kisit temizligi: `clear` hepsini, kategori degisimi yalnizca kategoriye bagli olanlari
  // (beden, nitelikler) siler. Marka, fiyat ve renk kullanicinin kendi tercihidir, kalir.
  if (patch.clear) {
    for (const field of REMOVABLE_FIELDS) {
      if (field !== "category") clearField(next, field);
    }
  } else if (categoryChanged) {
    clearField(next, "size");
    clearField(next, "attributes");
  }
  for (const field of patch.remove) clearField(next, field);

  if (patch.category !== undefined) next.category = patch.category;
  if (patch.brand !== undefined) {
    next.brand = patch.brand;
    // Ayni marka hem istenip hem dislanamaz: yeni beyan kazanir.
    next.excludeBrands = next.excludeBrands.filter(
      (b) => b.toLowerCase() !== patch.brand?.toLowerCase(),
    );
  }
  if (patch.excludeBrands !== undefined) {
    for (const brand of patch.excludeBrands) {
      if (!next.excludeBrands.some((b) => b.toLowerCase() === brand.toLowerCase())) {
        next.excludeBrands.push(brand);
      }
    }
    next.excludeBrands = next.excludeBrands.slice(0, CHAT_LIMITS.maxList);
    if (
      next.brand &&
      next.excludeBrands.some((b) => b.toLowerCase() === next.brand?.toLowerCase())
    ) {
      next.brand = null;
    }
  }
  if (patch.colors !== undefined) next.colors = patch.colors;
  if (patch.size !== undefined) next.size = patch.size;
  if (patch.priceMin !== undefined) next.priceMin = patch.priceMin;
  if (patch.priceMax !== undefined) next.priceMax = patch.priceMax;
  if (patch.attributes !== undefined) {
    next.attributes = { ...next.attributes, ...patch.attributes };
  }
  if (patch.sort !== undefined) next.sort = patch.sort;
  // Karar 0305: alt tur varsayimi sorguya baglidir; sorgu degisip yenisi gelmediyse tasinmaz.
  if (patch.secondaryTerms !== undefined) next.secondaryTerms = patch.secondaryTerms;
  else if (base && query !== base.query) delete next.secondaryTerms;
  // Karar 0340: tam urun kimligi yalniz o urunun aramasinda yasar.
  if (patch.exactQuery !== undefined) next.exactQuery = patch.exactQuery;
  else if (!base || query !== base.query || patch.brand !== undefined) delete next.exactQuery;

  reconcilePrices(next, patch);
  return next;
}

const TOPIC_STEM_CHARS = 5;

/** Turkce harfleri katlayip ilk 5 karaktere indirgenmis sozcukler ("telefonlar" ~ "telefon"). */
function foldTopic(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u");
}

/**
 * Konu sozcukleri: sorgu + kategori, MARKA sozcukleri haric ("samsung telefon" ile "samsung
 * tablet" ayni konu sayilmaz; marka konu degil kisittir).
 */
function topicTokens(intent: SearchIntent): Set<string> {
  const brandStems = new Set(
    foldTopic(intent.brand ?? "")
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 3)
      .map((word) => word.slice(0, TOPIC_STEM_CHARS)),
  );
  const out = new Set<string>();
  for (const word of foldTopic(`${intent.query} ${intent.category ?? ""}`).split(/[^a-z0-9]+/)) {
    const stem = word.slice(0, TOPIC_STEM_CHARS);
    if (word.length >= 3 && !brandStems.has(stem)) out.add(stem);
  }
  return out;
}

function sharesTopic(a: SearchIntent, b: SearchIntent): boolean {
  const left = topicTokens(a);
  for (const token of topicTokens(b)) if (left.has(token)) return true;
  return false;
}

/**
 * Konusmada ONCEKI konularin son niyetleri (en yeni ilk, en cok `max`): "onceki telefonlara don".
 * Yalniz modele baglam olarak verilir; hicbir filtre bu fonksiyonun sonucuyla otomatik uygulanmaz.
 * Sozcuk ortusmesi burada yalnizca ayni konunun surumlerini teke indirmek icindir.
 */
export function previousTopicIntents(
  history: ReadonlyArray<SearchIntent | null>,
  current: SearchIntent | null,
  max = 3,
): SearchIntent[] {
  const out: SearchIntent[] = [];
  for (let i = history.length - 1; i >= 0 && out.length < max; i--) {
    const intent = history[i];
    if (!intent) continue;
    if (current && sharesTopic(intent, current)) continue;
    if (out.some((kept) => sharesTopic(kept, intent))) continue;
    out.push(intent);
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOrNull(value: unknown, max: number): string | null {
  return cleanText(value, max);
}

function priceOrNull(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= CHAT_LIMITS.maxPriceTry
    ? value
    : null;
}

/**
 * Veritabanindan okunan niyeti dogrular. Sema degisse ya da satir elle bozulsa
 * bile sayfa cokmez: gecersizse `null` (niyet yokmus gibi davranilir).
 */
export function parseStoredIntent(raw: unknown): SearchIntent | null {
  if (!isRecord(raw)) return null;
  const query = textOrNull(raw.query, CHAT_LIMITS.queryChars);
  if (query === null) return null;
  const list = (value: unknown): string[] =>
    Array.isArray(value)
      ? value
          .map((item) => textOrNull(item, CHAT_LIMITS.shortText))
          .filter((item): item is string => item !== null)
          .slice(0, CHAT_LIMITS.maxList)
      : [];
  const attributes: Record<string, string> = {};
  if (isRecord(raw.attributes)) {
    for (const [key, value] of Object.entries(raw.attributes)) {
      const k = textOrNull(key, CHAT_LIMITS.questionId);
      const v = textOrNull(value, CHAT_LIMITS.shortText);
      if (k !== null && v !== null && Object.keys(attributes).length < CHAT_LIMITS.maxAttributes) {
        attributes[k] = v;
      }
    }
  }
  return {
    query,
    category: textOrNull(raw.category, CHAT_LIMITS.shortText),
    brand: textOrNull(raw.brand, CHAT_LIMITS.shortText),
    excludeBrands: list(raw.excludeBrands),
    colors: list(raw.colors),
    size: textOrNull(raw.size, CHAT_LIMITS.shortText),
    priceMin: priceOrNull(raw.priceMin),
    priceMax: priceOrNull(raw.priceMax),
    attributes,
    sort: raw.sort === "cheapest" || raw.sort === "balanced" ? raw.sort : null,
    ...(list(raw.secondaryTerms).length > 0 ? { secondaryTerms: list(raw.secondaryTerms) } : {}),
    ...(textOrNull(raw.exactQuery, CHAT_LIMITS.queryChars) !== null
      ? { exactQuery: textOrNull(raw.exactQuery, CHAT_LIMITS.queryChars) as string }
      : {}),
  };
}

export interface IntentChip {
  /** Kararli anahtar (React key ve test icin). */
  key: string;
  label: string;
}

function formatTry(value: number): string {
  return `${value.toLocaleString("tr-TR")} TL`;
}

/**
 * Anlasilan niyetin arayuz cipleri. Metinler arayuz dilinde: ALL CAPS yok,
 * yasakli kelime yok ("ucuz" yerine "fiyata göre", docs/glossary.md).
 */
/** Depolama/kapasite degeri ("128 gb") beden degildir; etiketi degeri taniyarak secilir. */
const STORAGE_SIZE = /^\s*\d+(?:[.,]\d+)?\s*(?:gb|tb|mb)\s*$/i;

export function sizeChipLabel(size: string): string {
  if (STORAGE_SIZE.test(size)) return `Depolama: ${size.replace(/\s+/g, " ").trim().toUpperCase()}`;
  return `Beden: ${size}`;
}

export function intentChips(intent: SearchIntent): IntentChip[] {
  const chips: IntentChip[] = [{ key: "query", label: intent.query }];
  if (intent.brand) chips.push({ key: "brand", label: `Marka: ${intent.brand}` });
  for (const brand of intent.excludeBrands) {
    chips.push({ key: `exclude:${brand}`, label: `${brand} hariç` });
  }
  if (intent.colors.length > 0) chips.push({ key: "colors", label: intent.colors.join(", ") });
  if (intent.size) chips.push({ key: "size", label: sizeChipLabel(intent.size) });
  if (intent.priceMin !== null && intent.priceMax !== null) {
    chips.push({
      key: "price",
      label: `${formatTry(intent.priceMin)} - ${formatTry(intent.priceMax)}`,
    });
  } else if (intent.priceMax !== null) {
    chips.push({ key: "price", label: `En fazla ${formatTry(intent.priceMax)}` });
  } else if (intent.priceMin !== null) {
    chips.push({ key: "price", label: `En az ${formatTry(intent.priceMin)}` });
  }
  for (const [key, value] of Object.entries(intent.attributes)) {
    chips.push({ key: `attr:${key}`, label: value });
  }
  if (intent.sort === "cheapest") chips.push({ key: "sort", label: "Fiyata göre" });
  return chips;
}

const foldWord = (text: string) =>
  text.toLocaleLowerCase("tr").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i");

const contentWords = (text: string): string[] =>
  foldWord(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 4);

/**
 * Netleştirme cevabından (seçenek/atlama) sonra yorumlayıcı sorguyu cevabın kendisine ("oyuncu")
 * indirgeyip aranan ürünü ("laptop soğutucu") kaybedebilir. Yeni sorgu ilk istekteki hiçbir içerik
 * sözcüğünü (ilk 4 harf) taşımıyorsa istek metni sorgunun başına eklenir; ürün adı kaybolmaz.
 * Saf; yeni model çağrısı yok.
 */
export function anchorQueryToTopic(query: string, topic: string): string {
  const topicWords = contentWords(topic);
  if (topicWords.length === 0) return query;
  const kept = new Set(contentWords(query).map((word) => word.slice(0, 4)));
  if (topicWords.some((word) => kept.has(word.slice(0, 4)))) return query;
  const merged = cleanText(`${topic.trim()} ${query}`.trim(), CHAT_LIMITS.queryChars);
  return merged ?? query;
}

/**
 * Karar 0335: soruyu atlamak ya da secenekle cevaplamak ayni aramayi surdurur. Model turu "yeni
 * konu" isaretlese de `refine` sayilir; yoksa soru defteri ve sayaci sifirlanip ayni soru yeniden
 * sorulur. Iliski sorusu (karar 0199) haric: orada yeni konu gecerli bir sonuctur.
 */
export function keepTopicOnAnswer(
  turn: ModelTurn,
  inputKind: "text" | "option" | "skip",
  pending: ClarifyQuestion | null,
): ModelTurn {
  if (inputKind === "text" || turn.action !== "search") return turn;
  const relationAsked = pending?.options.some(
    (option) => option.value === CARRY_FILTERS_VALUE || option.value === FRESH_SEARCH_VALUE,
  );
  if (relationAsked) return turn;
  if (turn.intent.reset !== true && turn.intent.relation !== "new_independent") return turn;
  return { ...turn, intent: { ...turn.intent, reset: false, relation: "refine" } };
}

/** Tek basina hicbir urunu tarif etmeyen kelimeler ("genel urunler", "bunu bul"). */
const PLACEHOLDER_WORDS = new Set(
  (
    "genel ürün ürünü ürünler ürünleri urun urunler çeşit çeşitli karışık farklı diğer tüm her " +
    "herhangi bir şey şeyler alışveriş bu bunu şunu bul ara arıyorum istiyorum lazım"
  ).split(" "),
);

function productWords(text: string | null | undefined): string[] {
  return (text ?? "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "" && !PLACEHOLDER_WORDS.has(word.toLocaleLowerCase("tr-TR")));
}

function describesProduct(text: string | null | undefined): text is string {
  return productWords(text).length > 0;
}

/**
 * Karar 0341: "Atla" turunda model yer tutucu bir sorgu ("genel urunler") yazabilir ya da yeniden
 * soru sorabilir (yalniz gorselde yedek tur da sorar). Sunucu sirasiyla onceki sorguyu,
 * kullanicinin yazdigi konuyu, atlanan sorunun en agirlikli secenegini arar.
 */
export function groundSkipQuery(
  turn: ModelTurn,
  inputKind: "text" | "option" | "skip",
  pending: ClarifyQuestion | null,
  currentQuery: string | null,
  topic: string | null,
): ModelTurn {
  if (inputKind !== "skip" || turn.action === "answer") return turn;
  const previous = describesProduct(currentQuery) ? currentQuery : null;
  if (turn.action === "search") {
    const { query, category, brand } = turn.intent;
    if (category || brand || describesProduct(query)) return turn;
    // Sorgu hic yazilmadiysa onceki arama aynen surer.
    if (query === undefined && previous) return turn;
  }
  const known = previous ?? (describesProduct(topic) ? topic : null);
  const option = known
    ? undefined
    : pending?.options
        .filter((o) => !o.any && describesProduct(o.label))
        .sort((a, b) => (b.share ?? 0) - (a.share ?? 0))[0];
  // "Giyim urunleri" -> "Giyim": yer tutucu sozcuk sorguya girmez.
  const grounded = cleanText(
    known ?? (option ? productWords(option.label).join(" ") : null),
    CHAT_LIMITS.queryChars,
  );
  if (grounded === null) return turn;
  // Karar 0344: urun istemeyen niyette verilen aramasiz cevap, atlanan soru yuzunden aramaya cevrilmez.
  if (turn.action === "reply" && turn.need !== null && turn.need !== "product_search") return turn;
  const note = option
    ? `Atladığın için önce "${option.label}" seçeneğine bakıyorum. Başka bir şey arıyorsan yazman yeterli.`
    : null;
  if (turn.action === "clarify" || turn.action === "reply") {
    return {
      action: "search",
      message: note ?? "Tamam, elimdekilerle arıyorum.",
      intent: { reset: false, clear: false, remove: [], query: grounded },
      ...(turn.imageSummary !== undefined ? { imageSummary: turn.imageSummary } : {}),
    };
  }
  return {
    ...turn,
    message: note ?? turn.message,
    intent: { ...turn.intent, query: grounded },
  };
}
