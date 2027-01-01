/** Kimlik, hesap, izinler ve yapay zekâ yanıtı bildirimi (karar 0345). */
import {
  adminHostPolicy,
  allowMobileRequest,
  appleNativeConfigFromEnv,
  authOriginForHost,
  CLIENT_HEADER,
  classifyAppleFailure,
  completeAppleNativeSignIn,
  createMobileSession,
  deleteAccount,
  deleteSession,
  getLeagueOverview,
  getMpOverview,
  hasAppleIdentity,
  hasChatImageConsent,
  hasMobileAiConsent,
  isChatImageEnabled,
  isMobileChallenge,
  isMobileState,
  isUuid,
  loadConversation,
  type MobileBlock,
  type MobileConfig,
  type MobileLeague,
  type MobileMe,
  mobileMinVersion,
  parseMobileClient,
  recordChatImageConsent,
  redeemMobileAuthCode,
  requestContextFromHeaders,
  requireAppUrl,
  resolveFeatures,
  revokeAppleNativeAccess,
  type SessionUser,
  StaffAccountDeletionError,
  submitFeedback,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { clientIp } from "../../../../lib/client-ip.ts";
import { loadMobileConversation } from "./feed.ts";
import { bearerToken, fail, json, notFound, readJson } from "./http.ts";

export function config(request: Request): Response {
  // Karar 0390: web ile aynı kayıt. Platform bildirimi yalnız arayüzü daraltabilir.
  const { platform } = parseMobileClient(request.headers.get(CLIENT_HEADER));
  const features = resolveFeatures({ userId: null, platform });
  const result: MobileConfig = {
    minVersion: mobileMinVersion(),
    chat: features.chat,
    image: features.image,
    link: features.link,
    sse: features.sse,
    chatManage: true,
    settings: true,
  };
  return json(result);
}

export async function league(user: SessionUser): Promise<Response> {
  const view = await getLeagueOverview(getDatabase(), user.id);
  const mp = view ? await getMpOverview(getDatabase(), user.id) : null;
  const result: MobileLeague = {
    league: view && {
      name: view.league.name,
      lp: view.lp,
      targetLp: view.promoteLp ?? view.keepLp,
      activeDays: view.activeDays,
      targetDays: view.promoteDays,
      status: view.status.message,
      note: view.status.note,
      weekEndsAt: view.weekEndsAt,
    },
    points: mp?.adultDeclared ? mp.balance : null,
    ...(mp ? { adult: mp.adultDeclared } : {}),
  };
  return json(result);
}

/** Sistem tarayıcısında açılan giriş başlangıcı: web'in mevcut akışına `next` ile gider. */
export function authStart(request: Request): Response {
  const params = new URL(request.url).searchParams;
  const provider = params.get("provider");
  const challenge = params.get("challenge");
  const state = params.get("state");
  if (!isMobileChallenge(challenge) || !isMobileState(state)) return fail(400, "invalid_input");
  const next = `/mobil/giris?${new URLSearchParams({ challenge, state, p: provider ?? "" })}`;
  const paths: Record<string, string> = {
    google: "/giris/google",
    apple: "/giris/apple",
    email: "/giris/eposta",
  };
  const path = provider ? paths[provider] : undefined;
  if (!path) return fail(400, "invalid_input");
  const origin = authOriginForHost(adminHostPolicy(), request.headers.get("host"), requireAppUrl);
  return new Response(null, {
    status: 303,
    headers: { location: `${origin}${path}?${new URLSearchParams({ next })}` },
  });
}

export async function authExchange(request: Request): Promise<Response> {
  if (!(await allowMobileRequest("sign_in", clientIp(request.headers), 20))) {
    return fail(429, "rate_limited");
  }
  const body = await readJson(request);
  const redeemed = await redeemMobileAuthCode({ code: body?.code, verifier: body?.verifier });
  if (!redeemed) return fail(401, "invalid_code");
  const token = await createMobileSession(getDatabase(), {
    userId: redeemed.userId,
    sourceSessionId: redeemed.sessionId,
    provider: redeemed.provider,
    ip: clientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
    context: requestContextFromHeaders(request.headers),
  });
  return token ? json({ token }) : fail(401, "invalid_code");
}

export async function authApple(request: Request): Promise<Response> {
  if (!(await allowMobileRequest("sign_in", clientIp(request.headers), 20))) {
    return fail(429, "rate_limited");
  }
  const body = await readJson(request);
  if (typeof body?.identityToken !== "string" || typeof body.rawNonce !== "string") {
    return fail(400, "invalid_input");
  }
  try {
    appleNativeConfigFromEnv();
  } catch (error) {
    console.error(`[mobil] apple not configured: ${classifyAppleFailure(error)}`);
    return fail(503, "unavailable");
  }
  try {
    const result = await completeAppleNativeSignIn(getDatabase(), {
      identityToken: body.identityToken,
      rawNonce: body.rawNonce,
      displayName: typeof body.displayName === "string" ? body.displayName : null,
      ip: clientIp(request.headers),
      userAgent: request.headers.get("user-agent"),
      context: requestContextFromHeaders(request.headers),
    });
    return json({ token: result.rawSessionToken });
  } catch (error) {
    console.error(`[mobil] apple sign-in failed: ${classifyAppleFailure(error)}`);
    return fail(401, "invalid_code");
  }
}

export async function signOut(request: Request): Promise<Response> {
  const token = bearerToken(request);
  if (token) await deleteSession(getDatabase(), token);
  return json({ status: "signed_out" });
}

export async function me(user: SessionUser): Promise<Response> {
  const db = getDatabase();
  const [chatImageConsent, aiConsent, appleLinked] = await Promise.all([
    hasChatImageConsent(db, user.id),
    hasMobileAiConsent(db, user.id),
    hasAppleIdentity(db, user.id),
  ]);
  const result: MobileMe = {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    },
    chatImageConsent,
    aiConsent,
    appleLinked,
  };
  return json(result);
}

export async function imageConsent(request: Request, user: SessionUser): Promise<Response> {
  const granted = (await readJson(request))?.granted;
  if (typeof granted !== "boolean") return fail(400, "invalid_input");
  if (granted && !isChatImageEnabled()) return fail(409, "unavailable");
  await recordChatImageConsent(getDatabase(), {
    userId: user.id,
    granted,
    source: granted ? "chat_image_prompt" : "account_settings",
  });
  return json({ status: "saved" });
}

export async function removeAccount(request: Request, user: SessionUser): Promise<Response> {
  const code = (await readJson(request))?.appleAuthorizationCode;
  // Apple izni önce iptal edilir; iptal başarısızsa silme yine yapılır (kullanıcının hakkı).
  let appleRevoked: boolean | null = null;
  if (typeof code === "string" && code.length > 0 && code.length < 2048) {
    try {
      await revokeAppleNativeAccess(code);
      appleRevoked = true;
    } catch (error) {
      appleRevoked = false;
      console.error(`[mobil] apple revoke failed: ${classifyAppleFailure(error)}`);
    }
  }
  try {
    await deleteAccount(getDatabase(), user.id);
  } catch (error) {
    if (error instanceof StaffAccountDeletionError) return fail(409, "staff_account");
    throw error;
  }
  return json({ status: "deleted", appleRevoked });
}

const REPORT_REASONS: Record<string, string> = {
  offensive: "Rahatsız edici ya da uygunsuz",
  wrong: "Yanlış ya da yanıltıcı",
  unsafe: "Tehlikeli",
  other: "Diğer",
};

/** Kullanıcının gördüğü yanıtın metni: yalnız düz metin değil, kartlar ve listeler de (karar 0403). */
function shownText(blocks: readonly MobileBlock[]): string {
  return blocks
    .flatMap((block) => {
      if (block.type === "text") return [block.markdown];
      if (block.type === "products")
        return block.products.map((p) => `Ürün: ${p.title} ${p.price}`);
      if (block.type === "live") return block.cards.map((c) => `Kart: ${c.title} ${c.priceLine}`);
      if (block.type === "notes") return block.lines;
      if (block.type === "sources") return block.sources.map((s) => `Kaynak: ${s.url}`);
      if (block.type === "comparison") {
        return block.comparison.rows.map((r) => `${r.label}: ${r.values.join(" | ")}`);
      }
      if (block.type === "question") return [block.question.title];
      return [];
    })
    .join("\n");
}

/** Yapay zekâ yanıtını bildirme: mevcut geri bildirim kaydına düşer (yönetim panelinde görünür). */
export async function report(request: Request, user: SessionUser): Promise<Response> {
  const body = await readJson(request);
  const conversationId = body?.conversationId;
  const seq = Number(body?.messageSeq);
  const reason = typeof body?.reason === "string" ? REPORT_REASONS[body.reason] : undefined;
  if (typeof conversationId !== "string" || !isUuid(conversationId) || !reason) {
    return fail(400, "invalid_input");
  }
  const view = await loadConversation(getDatabase(), { userId: user.id, conversationId });
  const message = view?.messages.find((m) => m.seq === seq && m.role === "assistant");
  if (!message) return notFound();
  const shown = (await loadMobileConversation(user, conversationId))?.messages.find(
    (m) => m.seq === seq && m.role === "assistant",
  );
  const content =
    shown?.role === "assistant" ? shownText(shown.blocks) || message.content : message.content;
  const comment = typeof body?.comment === "string" ? body.comment.slice(0, 1000) : "";
  const result = await submitFeedback(getDatabase(), {
    fields: [
      ["category", "bug"],
      ["title", "Yapay zekâ yanıtı bildirimi (mobil)"],
      [
        "message",
        `Neden: ${reason}\nSohbet: ${conversationId} #${seq}\n${comment}\n\nYanıt: ${content.slice(0, 2000)}`,
      ],
      ["priority", "high"],
    ],
    user: { id: user.id, email: user.email } as never,
    ip: clientIp(request.headers),
  });
  if (result.status === "ok") return json({ status: "ok" });
  return fail(result.status === "rate_limited" ? 429 : 503, result.status);
}
