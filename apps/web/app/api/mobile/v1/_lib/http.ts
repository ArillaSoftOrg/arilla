/**
 * Mobil API ortak parçaları (karar 0345). Kimlik YALNIZ `Authorization: Bearer`; çerez okunmaz,
 * bu yüzden siteler arası istek sahteciliği yüzeyi yoktur.
 */
import {
  canAccessProduct,
  renewSessionExpiry,
  type SessionUser,
  verifySessionToken,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { readBodyLimited } from "../../../../lib/limited-body.ts";

const HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: HEADERS });
}

export function fail(status: number, error: string, message?: string): Response {
  return json(message ? { error, message } : { error }, status);
}

export const notFound = () => fail(404, "not_found");

export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9_\-.=]{16,256})$/.exec(header);
  return match?.[1] ?? null;
}

export async function sessionUser(request: Request): Promise<SessionUser | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const user = await verifySessionToken(getDatabase(), token);
  if (!user) return null;
  // Karar 0361: uygulama kullanıldıkça oturum uzar (cihazda süre tutulmaz, çerez yok).
  await renewSessionExpiry(getDatabase(), token);
  return canAccessProduct(user) ? user : null;
}

const JSON_LIMIT = 16 * 1024;
/** Fotoğraf için tavan; gerçek tür/boyut denetimi `prepareChatImage`tedir. */
export const UPLOAD_LIMIT = 12 * 1024 * 1024;

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const body = await readBodyLimited(request, JSON_LIMIT);
  if (!body) return null;
  try {
    const value: unknown = JSON.parse(body.toString("utf8") || "{}");
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** `multipart/form-data` ya da JSON; fotoğraf yalnız çok parçalı gövdede gelir. */
export async function readSubmission(
  request: Request,
): Promise<{ fields: Record<string, unknown>; photo: File | null } | null> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.startsWith("multipart/form-data")) {
    const fields = await readJson(request);
    return fields ? { fields, photo: null } : null;
  }
  const body = await readBodyLimited(request, UPLOAD_LIMIT);
  if (!body) return null;
  const form = await new Response(new Uint8Array(body), {
    headers: { "content-type": type },
  }).formData();
  const fields: Record<string, unknown> = {};
  let photo: File | null = null;
  for (const [key, value] of form.entries()) {
    if (value instanceof File) {
      if (key === "photo") photo = value;
    } else if (key === "request") {
      try {
        fields.request = JSON.parse(value);
      } catch {
        return null;
      }
    } else {
      fields[key] = value;
    }
  }
  return { fields, photo };
}
