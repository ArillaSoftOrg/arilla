import {
  isMobileApiEnabled,
  isMobileChallenge,
  isMobileState,
  issueMobileAuthCode,
} from "@arilla/core";
import { verifySession } from "../../../lib/dal.ts";
import { isSameOriginPost } from "../../../lib/same-origin.ts";

const NO_STORE = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } as const;

/**
 * Onay gönderimi (karar 0345): tek kullanımlık kodu üretip uygulamaya döner. `303` yerine HTML:
 * CSP `form-action` form sonrası özel şemaya yönlendirmeyi engeller; `meta refresh` ve görünür
 * bağlantı engellenmez.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isMobileApiEnabled()) return new Response(null, { status: 404 });
  if (!isSameOriginPost(request)) return new Response(null, { status: 403 });
  const user = await verifySession();
  if (!user?.sessionId) return new Response(null, { status: 401 });
  const form = await request.formData();
  const challenge = form.get("challenge");
  const state = form.get("state");
  const p = form.get("p");
  if (!isMobileChallenge(challenge) || !isMobileState(state)) {
    return new Response(null, { status: 400 });
  }
  const code = await issueMobileAuthCode({
    userId: user.id,
    sessionId: user.sessionId,
    challenge,
    provider: p === "apple" || p === "email" ? p : "google",
  });
  // `code` ve `state` yalnız base64url karakterleri taşır; HTML'e güvenle yazılır.
  const target = `manicepte://auth?${new URLSearchParams({ code, state })}`.replace(/&/g, "&amp;");
  return new Response(
    `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="0;url=${target}"><title>Uygulamaya dönülüyor</title></head><body><p><a href="${target}">Uygulamaya dön</a></p></body></html>`,
    { headers: { ...NO_STORE, "Content-Type": "text/html; charset=utf-8" } },
  );
}
