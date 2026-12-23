import {
  adminHostPolicy,
  COVER_MAX_FIELDS_BYTES,
  COVER_MAX_FILE_BYTES,
  COVER_MAX_REQUEST_BYTES,
  CoverStorageError,
  evaluateAdminSession,
  hasCapability,
  isAdminRequestHost,
  isFreshAuth,
  isTrendCoverUploadEnabled,
  TrendValidationError,
  uploadTrendCover,
  verifySessionToken,
} from "@arilla/core";
import type { ObjectStorage } from "@arilla/core/storage";
import { getDatabase } from "@arilla/db";
import { revalidatePath } from "next/cache";
import { getCoverStorage } from "../../../../../lib/cover-storage.ts";
import { readBodyLimited } from "../../../../../lib/limited-body.ts";
import { readSessionCookie } from "../../../../../lib/session-cookie.ts";

/**
 * Trend kapağı yükleme (karar 0318). İnce istemci: iş mantığı `packages/core/src/admin/trend-cover.ts`.
 *
 * Savunma: (0) bayrak `TREND_COVER_UPLOAD` kapalıysa 404; (1) yalnız yönetim ana makinesi; (2) aynı-kökenli istek;
 * (3) çerezli oturum + `trends.manage` + yönetim oturumu süresi + TAZE giriş; (4) gövde boyut sınırı akışta uygulanır
 * (Caddy 6 MB'ın altında: dosya 5 MB); (5) core yeteneği ikinci kez denetler. Yetkisiz isteğe 404 (alanın varlığı
 * sezdirilmez). Yanıt gizli bilgi/yığın izi taşımaz; yalnız kod ve Türkçe doğrulama iletisi.
 */
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: NO_STORE });

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!(origin && host)) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function field(form: FormData, name: string): string | undefined {
  const value = form.get(name);
  return typeof value === "string" ? value : undefined;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!isTrendCoverUploadEnabled()) return json({ error: "not_found" }, 404);
  if (!isAdminRequestHost(adminHostPolicy(), request.headers.get("host"))) {
    return json({ error: "not_found" }, 404);
  }
  if (!sameOrigin(request)) return json({ error: "not_found" }, 404);
  const token = await readSessionCookie();
  const user = token ? await verifySessionToken(getDatabase(), token) : null;
  if (!(user && hasCapability(user.role, "trends.manage")))
    return json({ error: "not_found" }, 404);
  if (
    evaluateAdminSession({
      createdAt: user.sessionCreatedAt,
      lastUsedAt: user.sessionLastUsedAt,
    }) !== "ok"
  ) {
    return json({ error: "session_expired" }, 401);
  }
  if (!isFreshAuth(user.sessionCreatedAt)) return json({ error: "fresh_login_required" }, 403);

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    return json({ error: "bad_request" }, 400);
  }
  const body = await readBodyLimited(request, COVER_MAX_REQUEST_BYTES);
  if (body === null) return json({ error: "too_large" }, 413);

  let form: FormData;
  try {
    form = await new Response(new Uint8Array(body), {
      headers: { "content-type": contentType },
    }).formData();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "bad_request" }, 400);
  if (file.size > COVER_MAX_FILE_BYTES) return json({ error: "too_large" }, 413);
  let textBytes = 0;
  for (const [, value] of form.entries()) {
    if (typeof value === "string") textBytes += Buffer.byteLength(value);
  }
  if (textBytes > COVER_MAX_FIELDS_BYTES) return json({ error: "too_large" }, 413);

  let storage: ObjectStorage;
  try {
    storage = getCoverStorage();
  } catch {
    return json({ error: "not_configured" }, 503);
  }

  const { id } = await context.params;
  try {
    const result = await uploadTrendCover(
      getDatabase(),
      storage,
      { userId: user.id, role: user.role },
      {
        trendId: id,
        expected: {
          heroImageUrl: field(form, "expectedHeroImageUrl") ?? null,
          heroMediaKey: field(form, "expectedHeroMediaKey") ?? null,
        },
        file: Buffer.from(await file.arrayBuffer()),
        provenance: {
          kind: field(form, "kind"),
          note: field(form, "note"),
          licenseRef: field(form, "licenseRef"),
          aiProvider: field(form, "aiProvider"),
          aiModel: field(form, "aiModel"),
        },
        focalX: field(form, "focalX"),
        focalY: field(form, "focalY"),
        reason: field(form, "reason"),
      },
    );
    switch (result.status) {
      case "uploaded":
      case "unchanged":
        revalidatePath("/yonetim/trendler");
        revalidatePath("/trendler", "layout");
        return json(result.status === "uploaded" ? { ...result } : result);
      case "not_found":
      case "disabled":
        return json({ error: "not_found" }, 404);
      case "conflict":
        return json({ error: "conflict" }, 409);
      case "rate_limited":
        return json({ error: "rate_limited" }, 429);
    }
  } catch (error) {
    if (error instanceof TrendValidationError) {
      return json({ error: "invalid", message: error.message }, 422);
    }
    if (error instanceof CoverStorageError) return json({ error: "storage_unavailable" }, 502);
    // Beklenmeyen hata: ayrıntı yanıta sızmaz.
    console.error("[trend-cover] beklenmeyen hata", { name: (error as Error).name });
    return json({ error: "server_error" }, 500);
  }
}
