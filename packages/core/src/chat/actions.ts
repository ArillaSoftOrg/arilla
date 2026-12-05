/**
 * Yapilandirilmis sohbet aksiyonlari (karar 0233, plan F1). Saf: DB, ag, model yok.
 *
 * Bir cip ya da takip onerisi Turkce metne cevrilip modele GITMEZ: istemci `ActionEnvelope`
 * gonderir, sunucu burada dogrular ve niyeti deterministik olarak gunceller (`relation=refine`
 * esdegeri: yalniz ilgili alan degisir). `new_search` onceki kisitlari TASIMAZ.
 *
 * Dogrulama kurallari:
 * - Fiyat tam sayi kurustur, negatif olamaz, `CHAT_LIMITS.maxPriceTry` ustunde olamaz.
 * - Urun kimligi aksiyonun kaynagi olan turun snapshot'inda olmalidir (uydurma kimlik reddedilir).
 * - Kaldirilan filtre mevcut niyette gercekten olmalidir.
 * - Bilinmeyen alan / tur sessizce dusmez: `invalid` doner.
 */
import { CHAT_LIMITS, cleanText, type SearchIntent } from "./contract.ts";
import { emptyIntent } from "./intent.ts";

export const CHAT_ACTION_KINDS = [
  "set_price",
  "remove_filter",
  "set_sort",
  "compare",
  "similar_to",
  "show_all",
  "refresh_results",
  "new_search",
  "add_attribute",
] as const;
export type ChatActionKind = (typeof CHAT_ACTION_KINDS)[number];

export const REMOVABLE_ACTION_FIELDS = [
  "brand",
  "colors",
  "size",
  "price",
  "attribute",
  "category",
  "excludeBrands",
] as const;
export type RemovableActionField = (typeof REMOVABLE_ACTION_FIELDS)[number];

export type ChatAction =
  | { kind: "set_price"; minKurus: number | null; maxKurus: number | null }
  | { kind: "remove_filter"; field: RemovableActionField; value?: string }
  | { kind: "set_sort"; sort: "balanced" | "cheapest" }
  | { kind: "compare"; productIds: number[] }
  | { kind: "similar_to"; productId: number }
  | { kind: "show_all" }
  | { kind: "refresh_results" }
  | { kind: "new_search"; query: string }
  /**
   * Plan F3 (karar 0252): facet daraltma. Niyete yumusak oznitelik ekler (modelin "gurultu engelleme
   * olsun" yamasiyla ayni alan); oneri yalniz facet profilinde dolulugu >= 0,6 olan degerlerden gelir.
   */
  | { kind: "add_attribute"; key: string; value: string };

export interface ActionEnvelope {
  action: ChatAction;
  /** Kullaniciya gorunen etiket; kullanici mesaji olarak yazilir (<= 60 karakter). */
  label: string;
  source: "deterministic" | "ai";
  sourceTurnId: string;
  /** Aksiyonun uretildigi turdaki niyet surumu (`chat_turn.user_message_seq`). */
  stateVersion: number;
}

export type ActionRejection =
  | "invalid"
  | "unknown_product"
  | "filter_not_set"
  | "no_intent"
  | "stale"
  | "attribute_set";

const ATTRIBUTE_KEY = /^[a-z][a-z_]{0,23}$/;
const ATTRIBUTE_VALUE_MAX = 40;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_KURUS = CHAT_LIMITS.maxPriceTry * 100;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function kurus(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return undefined;
  if (value < 0 || value > MAX_KURUS) return undefined;
  return value;
}

const productId = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

/** Ham girdiyi kati bicimde ayristirir; tanimsiz alan ya da tip `null` doner. */
export function parseChatAction(raw: unknown): ChatAction | null {
  if (!isRecord(raw) || typeof raw.kind !== "string") return null;
  switch (raw.kind) {
    case "set_price": {
      if (!onlyKeys(raw, ["kind", "minKurus", "maxKurus"])) return null;
      const min = kurus(raw.minKurus);
      const max = kurus(raw.maxKurus);
      if (min === undefined || max === undefined) return null;
      if (min === null && max === null) return null;
      if (min !== null && max !== null && min > max) return null;
      return { kind: "set_price", minKurus: min, maxKurus: max };
    }
    case "remove_filter": {
      if (!onlyKeys(raw, ["kind", "field", "value"])) return null;
      if (!(REMOVABLE_ACTION_FIELDS as readonly unknown[]).includes(raw.field)) return null;
      const field = raw.field as RemovableActionField;
      if (raw.value === undefined) return { kind: "remove_filter", field };
      if (typeof raw.value !== "string") return null;
      const value = cleanText(raw.value, CHAT_LIMITS.shortText);
      return value ? { kind: "remove_filter", field, value } : null;
    }
    case "set_sort":
      if (!onlyKeys(raw, ["kind", "sort"])) return null;
      return raw.sort === "balanced" || raw.sort === "cheapest"
        ? { kind: "set_sort", sort: raw.sort }
        : null;
    case "compare": {
      if (!onlyKeys(raw, ["kind", "productIds"]) || !Array.isArray(raw.productIds)) return null;
      const ids = raw.productIds.map(productId);
      if (ids.some((id) => id === null)) return null;
      const unique = [...new Set(ids as number[])];
      return unique.length >= 2 && unique.length <= 3 && unique.length === ids.length
        ? { kind: "compare", productIds: unique }
        : null;
    }
    case "similar_to": {
      if (!onlyKeys(raw, ["kind", "productId"])) return null;
      const id = productId(raw.productId);
      return id === null ? null : { kind: "similar_to", productId: id };
    }
    case "show_all":
    case "refresh_results":
      return onlyKeys(raw, ["kind"]) ? { kind: raw.kind } : null;
    case "new_search": {
      if (!onlyKeys(raw, ["kind", "query"]) || typeof raw.query !== "string") return null;
      const query = cleanText(raw.query, CHAT_LIMITS.queryChars);
      return query ? { kind: "new_search", query } : null;
    }
    case "add_attribute": {
      if (!onlyKeys(raw, ["kind", "key", "value"])) return null;
      if (typeof raw.key !== "string" || !ATTRIBUTE_KEY.test(raw.key)) return null;
      if (typeof raw.value !== "string") return null;
      const value = cleanText(raw.value, ATTRIBUTE_VALUE_MAX);
      return value ? { kind: "add_attribute", key: raw.key, value } : null;
    }
    default:
      return null;
  }
}

export function parseActionEnvelope(raw: unknown): ActionEnvelope | null {
  if (!isRecord(raw)) return null;
  if (!onlyKeys(raw, ["action", "label", "source", "sourceTurnId", "stateVersion"])) return null;
  const action = parseChatAction(raw.action);
  if (!action) return null;
  if (typeof raw.label !== "string") return null;
  const label = cleanText(raw.label, CHAT_LIMITS.optionLabel);
  if (!label) return null;
  if (raw.source !== "deterministic" && raw.source !== "ai") return null;
  if (typeof raw.sourceTurnId !== "string" || !UUID.test(raw.sourceTurnId)) return null;
  if (
    typeof raw.stateVersion !== "number" ||
    !Number.isSafeInteger(raw.stateVersion) ||
    raw.stateVersion < 1
  )
    return null;
  return {
    action,
    label,
    source: raw.source,
    sourceTurnId: raw.sourceTurnId,
    stateVersion: raw.stateVersion,
  };
}

export interface ActionContext {
  /** Konusmanin GUNCEL niyeti. */
  intent: SearchIntent | null;
  /** Aksiyonun kaynagi olan turun `user_message_seq` degeri (guncel tur). */
  currentStateVersion: number | null;
  /** Kaynak turun `ready` snapshot'indaki urun kimlikleri; snapshot yoksa null. */
  snapshotProductIds: ReadonlySet<number> | null;
}

function filterIsSet(intent: SearchIntent, field: RemovableActionField, value?: string): boolean {
  switch (field) {
    case "brand":
      return intent.brand !== null && (value === undefined || intent.brand === value);
    case "colors":
      return value === undefined ? intent.colors.length > 0 : intent.colors.includes(value);
    case "excludeBrands":
      return value === undefined
        ? intent.excludeBrands.length > 0
        : intent.excludeBrands.includes(value);
    case "size":
      return intent.size !== null;
    case "price":
      return intent.priceMin !== null || intent.priceMax !== null;
    case "category":
      return intent.category !== null;
    case "attribute":
      return value === undefined
        ? Object.keys(intent.attributes).length > 0
        : Object.hasOwn(intent.attributes, value);
  }
}

/** Aksiyonu baglama karsi dogrular. `new_search` niyet gerektirmez. */
export function validateAction(
  envelope: ActionEnvelope,
  context: ActionContext,
): { ok: true } | { ok: false; reason: ActionRejection } {
  const { action } = envelope;
  if (action.kind === "new_search") return { ok: true };
  if (
    context.currentStateVersion === null ||
    envelope.stateVersion !== context.currentStateVersion
  ) {
    return { ok: false, reason: "stale" };
  }
  if (!context.intent) return { ok: false, reason: "no_intent" };
  switch (action.kind) {
    case "remove_filter":
      return filterIsSet(context.intent, action.field, action.value)
        ? { ok: true }
        : { ok: false, reason: "filter_not_set" };
    case "add_attribute":
      return Object.hasOwn(context.intent.attributes, action.key)
        ? { ok: false, reason: "attribute_set" }
        : { ok: true };
    case "compare":
    case "similar_to": {
      const ids = action.kind === "compare" ? action.productIds : [action.productId];
      const known = context.snapshotProductIds;
      return known && ids.every((id) => known.has(id))
        ? { ok: true }
        : { ok: false, reason: "unknown_product" };
    }
    default:
      return { ok: true };
  }
}

export type ActionEffect =
  /** Niyet degisti: yeni arama turu, model cagrisi YOK. */
  | { kind: "search"; intent: SearchIntent }
  /** Gorunum degisti (tum sonuclar, guncel sonuclar): ayni niyet, yeni snapshot gorunumu. */
  | { kind: "view"; view: "show_all" | "refresh_results" }
  /** Urun araci (karsilastirma, benzerleri): niyet degismez. */
  | { kind: "tool"; tool: "compare" | "similar_to"; productIds: number[] };

const toTry = (value: number | null): number | null =>
  value === null ? null : Math.floor(value / 100);

/** Dogrulanmis aksiyonun etkisi. Saf; niyet kopyalanir, girdi degismez. */
export function applyAction(intent: SearchIntent | null, action: ChatAction): ActionEffect {
  if (action.kind === "new_search") return { kind: "search", intent: emptyIntent(action.query) };
  if (action.kind === "show_all" || action.kind === "refresh_results") {
    return { kind: "view", view: action.kind };
  }
  if (action.kind === "compare") {
    return { kind: "tool", tool: "compare", productIds: action.productIds };
  }
  if (action.kind === "similar_to") {
    return { kind: "tool", tool: "similar_to", productIds: [action.productId] };
  }
  if (!intent) throw new Error("applyAction requires an intent");
  const next: SearchIntent = {
    ...intent,
    excludeBrands: [...intent.excludeBrands],
    colors: [...intent.colors],
    attributes: { ...intent.attributes },
  };
  switch (action.kind) {
    case "set_price":
      next.priceMin = toTry(action.minKurus);
      next.priceMax = toTry(action.maxKurus);
      break;
    case "set_sort":
      next.sort = action.sort;
      break;
    case "add_attribute":
      next.attributes[action.key] = action.value;
      break;
    case "remove_filter":
      switch (action.field) {
        case "brand":
          next.brand = null;
          break;
        case "colors":
          next.colors =
            action.value === undefined ? [] : next.colors.filter((c) => c !== action.value);
          break;
        case "excludeBrands":
          next.excludeBrands =
            action.value === undefined ? [] : next.excludeBrands.filter((b) => b !== action.value);
          break;
        case "size":
          next.size = null;
          break;
        case "price":
          next.priceMin = null;
          next.priceMax = null;
          break;
        case "category":
          next.category = null;
          break;
        case "attribute":
          if (action.value === undefined) next.attributes = {};
          else delete next.attributes[action.value];
          break;
      }
      break;
  }
  return { kind: "search", intent: next };
}
