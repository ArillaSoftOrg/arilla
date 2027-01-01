/**
 * Konusmali kesif ayarlari (docs/decisions/0074). Ortamdan YALNIZCA sunucuda
 * okunur; hicbiri `NEXT_PUBLIC_` degildir.
 *
 * `CHAT_DISCOVERY_ENABLED=true` verilmedikce ozellik kapalidir (varsayilan):
 * ana sayfa kutusu eskisi gibi `/ara`ya gider, `/sohbet` 404 doner. Hukuk
 * onayi gelmeden acilmaz (karar 0074 "Etkinlestirme kosulu").
 */
import { getLlmClient } from "../llm/gemini.ts";
import { QUOTA_POLICY, type WindowLimits } from "../quota/policy.ts";
import { type ChatInterpreter, GeminiChatInterpreter } from "./interpreter.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** Saatlik sohbet mesaji (`quota/policy.ts`); `CHAT_TURNS_PER_HOUR` yalnizca saati ezer. */
export const DEFAULT_CHAT_TURNS_PER_HOUR = QUOTA_POLICY.chat_message.hour;
export const MAX_USER_MESSAGES_PER_CONVERSATION = 60;
export const USER_MESSAGE_MAX = 1000;
export const CHAT_RETENTION_DAYS = 90;
export const CHAT_LEASE_SECONDS = 60;

export function isChatDiscoveryEnabled(env: Env = process.env): boolean {
  return env.CHAT_DISCOVERY_ENABLED?.trim() === "true";
}

/**
 * Sohbet sonuc blogu v2 (karar 0200): ozet satiri, kademeli gosterim, eski bloklari daraltma.
 * `CHAT_UX_V2=true` verilmedikce kapali (varsayilan): bugunku blok duzeni aynen kalir.
 */
export function isChatUxV2Enabled(env: Env = process.env): boolean {
  return isChatDiscoveryEnabled(env) && env.CHAT_UX_V2?.trim() === "true";
}

/**
 * Tur kaydi, yapilandirilmis aksiyon ve sonuc snapshot'i (karar 0233). `CHAT_TURN_V3=true`
 * verilmedikce kapali: bugunku akis aynen kalir, tur tablolari bos kalir.
 */
/**
 * Sohbet paylasim baglantisi (karar 0256): `CHAT_SHARE_ENABLED=true` verilmedikce kapali
 * (varsayilan). Kapaliyken paylas dugmesi gorunmez, olusturma reddedilir ve baglanti 404 doner.
 * Uretimde acilmasi KVKK incelemesi sonrasidir (docs/kvkk.md).
 */
export function isChatShareEnabled(env: Env = process.env): boolean {
  return isChatDiscoveryEnabled(env) && env.CHAT_SHARE_ENABLED?.trim() === "true";
}

export function isChatTurnV3Enabled(env: Env = process.env): boolean {
  return isChatDiscoveryEnabled(env) && env.CHAT_TURN_V3?.trim() === "true";
}

/**
 * Cevap urun atiflari (karar 0270): cevap, gorulen turun snapshot'indan yazilir ve dayandigi urun
 * kartlari gosterilir. Varsayilan KAPALI; yalniz tam olarak "on".
 */
export function isChatAnswerProductRefsEnabled(env: Env = process.env): boolean {
  return isChatDiscoveryEnabled(env) && env.CHAT_ANSWER_PRODUCT_REFS?.trim() === "on";
}

/**
 * Sonuc cevabi pilotu (karar 0203). `CHAT_RESULT_ANSWER=true` VE kullanici `CHAT_RESULT_ANSWER_USERS`
 * listesinde (virgulle ayrilmis kimlikler; `*` = herkes, yalniz pilot sonrasi onayla) ise acik.
 * Liste bos/yoksa kapali: bayrak tek basina kimseye acmaz.
 */
export function isChatAnswerEnabled(userId: number, env: Env = process.env): boolean {
  if (!isChatDiscoveryEnabled(env) || env.CHAT_RESULT_ANSWER?.trim() !== "true") return false;
  const list = (env.CHAT_RESULT_ANSWER_USERS ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return list.includes("*") || list.includes(String(userId));
}

/**
 * Sohbet gorsel eki (karar 0078). `CHAT_IMAGE_ENABLED=true` verilmedikce kapali;
 * hukuk onayi gelmeden acilmaz. Sohbetin kendisi de acik olmalidir.
 */
export function isChatImageEnabled(env: Env = process.env): boolean {
  return isChatDiscoveryEnabled(env) && env.CHAT_IMAGE_ENABLED?.trim() === "true";
}

/**
 * Sohbette ürün linki araması (karar 0090). `CHAT_LINK_ENABLED=true` verilmedikçe
 * kapalı (varsayılan): bağlantı içeren mesaj bugünkü gibi işlenir. Sohbetin
 * kendisi de açık olmalıdır. Link çözümü modelsizdir; hak/kuyruk `runChargedLinkSearch`.
 */
export function isChatLinkEnabled(env: Env = process.env): boolean {
  return isChatDiscoveryEnabled(env) && env.CHAT_LINK_ENABLED?.trim() === "true";
}

/**
 * Link tercihi metni için TEK Gemini çağrısı (karar 0090, kural 1 beşinci istisna).
 * Varsayılan kapalı; `CHAT_LINK_ENABLED` de açık olmalıdır.
 */
export function isChatLinkInterpretEnabled(env: Env = process.env): boolean {
  return isChatLinkEnabled(env) && env.CHAT_LINK_INTERPRET_ENABLED?.trim() === "true";
}

export function chatTurnsPerHour(env: Env = process.env): number {
  const parsed = Number.parseInt(env.CHAT_TURNS_PER_HOUR ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_CHAT_TURNS_PER_HOUR;
  return Math.min(parsed, 200);
}

/** Sohbet mesaji havuzunun dort penceresi; saat `chatTurnsPerHour` ile ezilebilir. */
export function chatMessageLimits(env: Env = process.env): WindowLimits {
  return { ...QUOTA_POLICY.chat_message, hour: chatTurnsPerHour(env) };
}

/** Karar 0299: test hesabinin gunluk tavani bunu asamaz. */
export const CHAT_TEST_QUOTA_MAX_DAILY = 200;

/**
 * Karar 0299: yetkili test hesabi icin SINIRLI ek sohbet hakki. `CHAT_TEST_QUOTA_USERS` (virgulle
 * ayrilmis kimlikler; `*` kabul edilmez) VE `CHAT_TEST_QUOTA_DAILY` (genel gunluk sinirdan buyuk
 * tam sayi) birlikte gecerliyse o kimlik icin pencereler, aksi halde `null` (genel sinir gecerli).
 * Genel sinirlar degismez, sayaclar ortaktir ve sifirlanmaz.
 */
export function chatTestQuotaLimits(userId: number, env: Env = process.env): WindowLimits | null {
  const users = (env.CHAT_TEST_QUOTA_USERS ?? "").split(",").map((part) => part.trim());
  if (!users.includes(String(userId))) return null;
  const raw = env.CHAT_TEST_QUOTA_DAILY?.trim() ?? "";
  if (!/^\d+$/.test(raw)) return null;
  const day = Math.min(Number(raw), CHAT_TEST_QUOTA_MAX_DAILY);
  if (day <= QUOTA_POLICY.chat_message.day) return null;
  return {
    hour: Math.max(chatTurnsPerHour(env), Math.min(day, 60)),
    day,
    week: day * 5,
    month: day * 15,
  };
}

/**
 * Kullanici basina MODEL CAGIRAN tur sayisi (`runTurnAction` tekrar dongusu siniri).
 * Normalde bir mesaj bir tur (saatte `chatTurnsPerHour`); saat tavani bunun 3 kati,
 * yani yalnizca art arda basarisiz yeniden denemeleri keser. Ayri sayac anahtari
 * kullanir (`turn:<id>`), havuz tablosu degismez.
 */
export function chatTurnRunLimits(env: Env = process.env): WindowLimits {
  return { hour: chatTurnsPerHour(env) * 3, day: 200, week: 800, month: 2400 };
}

/**
 * Gorsel COZME denemesi (CPU/bellek: sharp, 4 MB'a kadar) kullanici basina siniri. Mesaj kotasi
 * decode'dan SONRA harcaniyordu; gecerli ama sinirsiz sayida gorsel gonderen oturumlu kullanici
 * kota dolsa bile islemciyi yakabilirdi. Saatlik deger mesaj tavaninin 2 kati; ayri sayac
 * anahtari (`img:<id>`), havuz tablosu degismez.
 */
export function chatImageDecodeLimits(env: Env = process.env): WindowLimits {
  return { hour: chatTurnsPerHour(env) * 2, day: 120, week: 600, month: 1800 };
}

/** `api_usage.operation`; `/ara` anlik yorumundan (`query_interpretation_realtime`) AYRI butce. */
export const CHAT_TURN_OPERATION = "chat_turn";

/** Europe/Istanbul gunu basina sohbet saglayici HTTP denemesi tavani (tum kullanicilar). */
export const CHAT_DAILY_CALL_CAP = 3000;

/**
 * Sohbet istemcisi: 12 sn x en cok 2 deneme (en kotu ~25 sn); sayfanin `maxDuration`
 * (60 sn) butcesi icinde kalir ve takili bir saglayici sunucu islemini uzun tutmaz.
 */
export const CHAT_CLIENT_OPTIONS = { timeoutMs: 12_000, maxAttempts: 2 } as const;

/** Anahtar yoksa `LlmError("missing_api_key")` atar; cagiran "saglayici hatasi" sayar. */
export function getChatInterpreter(env: Env = process.env): ChatInterpreter {
  return new GeminiChatInterpreter(getLlmClient(env, CHAT_CLIENT_OPTIONS));
}
