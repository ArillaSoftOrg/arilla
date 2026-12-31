import type { MobileBlock } from "@contract";
import { fetch } from "expo/fetch";
import Constants from "expo-constants";
import { Platform } from "react-native";

export const API_URL = String(Constants.expoConfig?.extra?.apiUrl ?? "https://manicepte.com");
export const API_ROOT = `${API_URL}/api/mobile/v1`;

// okhttp'nin varsayılan kimliği sunucuda bot sayılır; mağaza çıkışı için uygulama kendini tanıtır.
export const USER_AGENT = `ManiCepte/${Constants.expoConfig?.version ?? "1"} (${Platform.OS} ${Platform.Version}) Mobile`;

// Karar 0386: bu sürümün çizebildiği bloklar; yeni tür eklenince burada da yazılmadan derlenmez.
const BLOCKS: Record<MobileBlock["type"], true> = {
  text: true,
  question: true,
  products: true,
  notes: true,
  comparison: true,
  chips: true,
  live: true,
  linkSource: true,
  pending: true,
  timeline: true,
  sources: true,
  failed: true,
};
const CLIENT = `${Platform.OS}; ${Constants.expoConfig?.version ?? "1.0.0"}; blocks=${Object.keys(BLOCKS).join(",")}`;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

let token: string | null = null;
let onUnauthorized: () => void = () => {};

export function setApiToken(value: string | null): void {
  token = value;
}

export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

export function apiHeaders(): Record<string, string> {
  return {
    Accept: "application/json",
    "User-Agent": USER_AGENT,
    "X-ManiCepte-Client": CLIENT,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function api<T>(
  path: string,
  options: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown; form?: FormData } = {},
): Promise<T> {
  const sent = token;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.form ? 60_000 : 25_000);
  let response: Awaited<ReturnType<typeof fetch>>;
  try {
    response = await fetch(`${API_ROOT}/${path}`, {
      method: options.method ?? "GET",
      headers: {
        ...apiHeaders(),
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: options.form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(0, "offline");
  } finally {
    clearTimeout(timer);
  }
  const data = (await response.json().catch(() => null)) as
    | (T & { error?: string; status?: string })
    | null;
  if (response.status === 401 && sent && sent === token) onUnauthorized();
  if (!response.ok || data === null) {
    throw new ApiError(response.status, data?.error ?? data?.status ?? "error");
  }
  return data;
}

const MESSAGES: Record<string, string> = {
  offline: "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.",
  rate_limited: "Kısa sürede çok fazla istek gönderildi. Biraz bekleyip tekrar dene.",
  busy: "Önceki yanıt hâlâ hazırlanıyor.",
  conversation_full: "Bu sohbet doldu. Yeni bir sohbet başlat.",
  image_limit: "Fotoğraf sınırına ulaştın. Biraz sonra tekrar dene.",
  consent_required: "Fotoğrafla arama için önce izin vermen gerekiyor.",
  invalid_input: "Bu mesaj gönderilemedi. Metni kontrol et.",
  invalid_type: "Bu dosya türü desteklenmiyor. JPEG, PNG ya da WebP seç.",
  too_large: "Fotoğraf çok büyük. Daha küçük bir görsel seç.",
  unprocessable: "Fotoğraf işlenemedi. Başka bir görsel dene.",
  unavailable: "Bu özellik şu anda kullanılamıyor.",
  stale: "Sohbet güncellendi. Yeni seçeneklerden birini kullan.",
  no_email: "Hesabında e-posta adresi yok.",
  invalid_name: "Bu ad kaydedilemedi. Başka bir ad dene.",
  not_found: "Aradığın içerik bulunamadı.",
};

export function errorText(error: unknown): string {
  const code = error instanceof ApiError ? error.code : "error";
  return MESSAGES[code] ?? "Bir sorun oluştu. Tekrar dene.";
}
