/**
 * Tercih defteri (karar 0283). Konusmadan turetilen, saf ve migration'siz durum: hangi facet'ler
 * soruldu, cevaplandi, atlandi ya da yapay zekaya birakildi. Amaci tekrar sormayi YAPISAL olarak
 * engellemek; kullaniciyi kilitlemez: kullanici istedigi an tercihini serbest metinle degistirir
 * (niyet yamasi onu isler), defter yalniz MOTORUN yeniden sormasini kisitlar.
 */
import { canonicalFacet } from "./facets.ts";

export type LedgerEvent =
  /**
   * Asistan bir soru sordu; facet bilinmiyorsa `null` (acik uclu ya da eski kayit). `options`:
   * secenek etiketleri; ayni facet'in DAHA DERIN bir sorusu ile gercek tekrari ayirt etmek icin.
   */
  | { type: "asked"; facet: string | null; options?: readonly string[] }
  /** Kullanici bekleyen soruyu cevapladi: secenek, serbest metin ya da atlama. */
  | {
      type: "answer";
      kind: "option" | "text" | "skip";
      text: string;
      /** Secilen secenek "fark etmez / sen sec" (`any`) idi: kesin devretme, metin taramasi gerekmez. */
      delegate?: boolean;
    }
  /** Konu degisti: onceki konunun tercihleri yeni konuya tasinmaz. */
  | { type: "topic_reset" };

export interface Ledger {
  /** Bu konuda sorulan, siralamayla (kanonik facet). */
  asked: string[];
  answered: string[];
  skipped: string[];
  delegated: string[];
  /** Cevaplanmamis, bekleyen soru (kanonik facet) ya da `null`. */
  pending: string | null;
  /** Facet basina sorulan soru secenek kumeleri (katlanmis etiketler). */
  askedOptions: Record<string, string[][]>;
}

export const emptyLedger = (): Ledger => ({
  asked: [],
  answered: [],
  skipped: [],
  delegated: [],
  pending: null,
  askedOptions: {},
});

/** Belirli bir soruya bagli olmayan (genel) devretme isareti. */
const ANY_FACET = "*";

/** "Fark etmez", "sen sec" gibi karari yapay zekaya birakan ifadeler (normalize metinde). */
const DELEGATION = [
  "fark etmez",
  "farketmez",
  "farki yok",
  "onemli degil",
  "sen sec",
  "sen karar ver",
  "sen bul",
  "sana birakiyorum",
  "sana kalmis",
  "hepsi olur",
  "herhangi",
  "bilmiyorum",
  "bilmem",
  "emin degilim",
];

/** Turkce kucultme + aksan katlama ("Sen Seç" -> "sen sec"). */
const fold = (text: string): string =>
  text
    .toLocaleLowerCase("tr-TR")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Soru yokken de karari acikca devreden ifadeler ("telefon alacagim, sen karar ver"). Belirsizlik
 * ifadeleri ("bilmiyorum", "emin degilim") burada YOKTUR: soru yokken yardim isteyen kullaniciya
 * yine soru sorulabilmeli.
 */
const EXPLICIT_HANDOVER = [
  "sen karar ver",
  "sen sec",
  "sen bul",
  "sen oner",
  "sana birakiyorum",
  "sana birak",
  "karar senin",
];

export function isExplicitHandover(text: string): boolean {
  const normalized = fold(text);
  return normalized !== "" && EXPLICIT_HANDOVER.some((phrase) => normalized.includes(phrase));
}

export function isDelegation(text: string): boolean {
  const normalized = fold(text);
  if (normalized === "") return false;
  return DELEGATION.some((phrase) => normalized.includes(phrase));
}

const add = (list: string[], facet: string) => {
  if (!list.includes(facet)) list.push(facet);
};

export function applyLedgerEvent(ledger: Ledger, event: LedgerEvent): Ledger {
  if (event.type === "topic_reset") return emptyLedger();
  const next: Ledger = {
    asked: [...ledger.asked],
    answered: [...ledger.answered],
    skipped: [...ledger.skipped],
    delegated: [...ledger.delegated],
    pending: ledger.pending,
    askedOptions: { ...ledger.askedOptions },
  };
  if (event.type === "asked") {
    const facet = event.facet ? canonicalFacet(event.facet) : null;
    if (facet) {
      add(next.asked, facet);
      next.askedOptions[facet] = [
        ...(ledger.askedOptions[facet] ?? []),
        (event.options ?? []).map(fold),
      ];
    }
    next.pending = facet;
    return next;
  }
  const facet = ledger.pending;
  next.pending = null;
  if (!facet) {
    // Soru yokken acik devretme (gercek model olcumu, karar 0283): belirli bir facet'e bagli degil.
    if (event.kind === "text" && isExplicitHandover(event.text)) add(next.delegated, ANY_FACET);
    return next;
  }
  if (event.kind === "skip") add(next.skipped, facet);
  else if (event.delegate === true || isDelegation(event.text)) add(next.delegated, facet);
  else add(next.answered, facet);
  return next;
}

export function buildLedger(events: readonly LedgerEvent[]): Ledger {
  return events.reduce(applyLedgerEvent, emptyLedger());
}

/** Bu facet'i motor yeniden SORMAMALI mi (cevaplanmis, atlanmis ya da devredilmis)? */
export function isSettled(ledger: Ledger, facet: string): boolean {
  const key = canonicalFacet(facet);
  return (
    ledger.answered.includes(key) || ledger.skipped.includes(key) || ledger.delegated.includes(key)
  );
}

/** Kullanici bu konuda karari tamamen yapay zekaya biraktiysa daha fazla soru sorulmaz. */
export function hasDelegated(ledger: Ledger): boolean {
  return ledger.delegated.length > 0;
}

interface IntentLike {
  brand: string | null;
  colors: readonly string[];
  size: string | null;
  priceMin: number | null;
  priceMax: number | null;
  attributes: Readonly<Record<string, string>>;
}

/** Niyette zaten karsiligi olan facet'ler: kullanici metinde soylediyse tekrar sorulmaz. */
export function facetsKnownFromIntent(intent: IntentLike | null): string[] {
  if (!intent) return [];
  const out: string[] = [];
  if (intent.priceMin !== null || intent.priceMax !== null) out.push("budget");
  if (intent.brand) out.push("brand");
  if (intent.colors.length > 0) out.push("color");
  if (intent.size) out.push("size");
  for (const key of Object.keys(intent.attributes)) add(out, canonicalFacet(key));
  return out;
}

function overlap(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 1;
  const set = new Set(a);
  const shared = b.filter((label) => set.has(label)).length;
  return shared / Math.min(a.length, b.length);
}

/**
 * Bu soru, onceden SORULMUS ve cevaplanmis/atlanmis bir sorunun tekrari mi? Atlanan ya da
 * devredilen facet hic yeniden sorulmaz; cevaplanan facet'in secenekleri belirgin FARKLIYSA
 * (ornegin ust tur secildikten sonra alt tur) daha derin bir asama sayilir ve sorulabilir.
 */
export function isRepeatQuestion(
  ledger: Ledger,
  intent: IntentLike | null,
  facet: string,
  optionLabels: readonly string[],
): boolean {
  const key = canonicalFacet(facet);
  if (facetsKnownFromIntent(intent).includes(key)) return true;
  if (ledger.skipped.includes(key) || ledger.delegated.includes(key)) return true;
  if (!ledger.answered.includes(key)) return false;
  const labels = optionLabels.map(fold);
  const previous = ledger.askedOptions[key] ?? [];
  if (previous.length === 0 || labels.length === 0) return true;
  return previous.some((set) => overlap(set, labels) >= 0.5);
}

/** Facet'i sormak anlamsiz mi: defterde yerlesmis ya da niyette zaten var. */
export function isFacetKnown(ledger: Ledger, intent: IntentLike | null, facet: string): boolean {
  const key = canonicalFacet(facet);
  return isSettled(ledger, key) || facetsKnownFromIntent(intent).includes(key);
}
