"use server";

import { createHash } from "node:crypto";
import {
  type AssistantPreview,
  type ChatAttachmentInput,
  type ChatInputRequest,
  canAccessProduct,
  cleanSubmissionText,
  consumeChatFeedbackQuota,
  createChatTimer,
  createConversation,
  createShareLink,
  defaultLiveSessionStore,
  executeResearch,
  extendShareLink,
  getChatInterpreter,
  getChatLinkView,
  getTurnStatus,
  hasChatImageConsent,
  isChatDiscoveryEnabled,
  isChatImageEnabled,
  isChatLinkEnabled,
  isChatLiveEnabledFor,
  isChatShareEnabled,
  isChatTurnV3Enabled,
  isChatUxV2Enabled,
  isFeatureUser,
  isRedisUnavailableError,
  isUuid,
  isValidRequestKey,
  type LiveLinkResult,
  loadConversation,
  logChatTimings,
  parseViewTab,
  prepareChatImage,
  processPendingTurn,
  processPendingTurnDetailed,
  recordChatImageConsent,
  requestSearchRetry,
  resolveLiveChatLink,
  restoreSearch,
  revokeShareLink,
  type SearchRetryStatus,
  setExplanationFeedback,
  setResultFeedback,
  submitChatAction,
  submitUserMessage,
  syncMp,
} from "@arilla/core";
import type { PublicError } from "@arilla/core/errors";
import { getDatabase } from "@arilla/db";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { type ChatUnavailableReason, chatUnavailableHref } from "../chat-unavailable.ts";
import { homeConversationHref, homeGuestHref } from "../home-chat-mode.ts";
import { actionError, errorFromLlmCode, SESSION_EXPIRED } from "../lib/action-error.ts";
import { withChatStart } from "../lib/chat-start-flag.ts";
import { verifySession } from "../lib/dal.ts";

/**
 * Konusmali kesif sunucu eylemleri (docs/decisions/0074). Hepsi KENDI oturum ve
 * ozellik denetimini yapar: proxy ya da sayfa tek basina yetmez, eylemler dogrudan
 * cagrilabilir. Is mantigi `packages/core/src/chat` icindedir; burada yalnizca
 * girdi dogrulama ve yanit sekli vardir. Yanitlar yalnizca sabit durum kodlari
 * tasir: mesaj metni, model yaniti ya da hata ayrintisi istemciye donmez.
 */

/** Anonim ana sayfa aramasi: sorguyu ana sayfadaki misafir sohbet kabugunda sonuc anina tasir (karar 0204). */
function gatedSearchHref(text: string): string {
  return homeGuestHref(text);
}

/**
 * Ilk turu yanit gittikten sonra baslatir (`after()`); `processPendingTurn`in kirasi
 * es zamanli ikinci Gemini cagrisini engeller. Kurulamazsa (anahtar yok, `after`
 * yok) sessizce birakilir: istemci kurtarma yolu (`runTurnAction`) turu baslatir.
 */
function scheduleInitialTurn(
  db: ReturnType<typeof getDatabase>,
  userId: number,
  conversationId: string,
): void {
  try {
    const interpreter = getChatInterpreter();
    after(async () => {
      // Asla firlatmaz; hata olursa kira birakilir ve kurtarma yolu calisir.
      const result = await processPendingTurn(db, { userId, conversationId, interpreter });
      // Karar 0348: arastirma turu kapanir kapanmaz baslar; sayfanin yoklamasini beklemez.
      if (result.status === "answered") await executeResearch(db, { userId, conversationId });
    });
  } catch {
    // Kurtarma yolu devralir.
  }
}

/**
 * Istemci anahtar gondermediyse (JS'siz form, duz metin yolu) cift tiklama/yeniden gonderim
 * ikinci sohbet ve ikinci kota birimi harcamasin: ayni kullanici + ayni metin icin 10 sn'lik
 * kovada deterministik anahtar. Kova siniri seyrek bir cift gonderime izin verebilir; zararsizdir.
 */
function implicitRequestKey(userId: number, text: string, now: number = Date.now()): string {
  const bucket = Math.floor(now / 10_000);
  const digest = createHash("sha256").update(`${userId}:${bucket}:${text}`).digest("hex");
  return `auto-${digest.slice(0, 40)}`;
}

function unavailableReason(
  created: Awaited<ReturnType<typeof createConversation>> | null,
): ChatUnavailableReason {
  return created?.status === "rate_limited" ? `quota_${created.window ?? "hour"}` : "error";
}

/** Ana sayfa kutusu: sohbet olusturur, ilk mesaji kaydeder, ayni sayfada `/?s=<id>`ye gecer (karar 0204). */
export async function startConversationAction(formData: FormData): Promise<void> {
  const raw = formData.get("q");
  const text = typeof raw === "string" ? raw.trim().slice(0, 500) : "";
  if (!text) redirect("/");

  const user = await verifySession();
  if (isChatDiscoveryEnabled() && !user && canAccessProduct(user)) {
    redirect(gatedSearchHref(text));
  }
  // Karar 0299: sohbet acilamiyorsa SESSIZCE aramaya gidilmez; mesaj korunur, neden soylenir.
  if (!isChatDiscoveryEnabled() || !canAccessProduct(user)) {
    redirect(chatUnavailableHref(text, "unavailable"));
  }
  if (!user) redirect(chatUnavailableHref(text, "session"));

  const db = getDatabase();
  let created: Awaited<ReturnType<typeof createConversation>> | null = null;
  try {
    created = await createConversation(db, {
      userId: user.id,
      message: text,
      requestKey: implicitRequestKey(user.id, text),
    });
  } catch (error) {
    console.error("[chat] create failed", error instanceof Error ? error.name : "unknown");
  }
  if (created?.status !== "created") {
    redirect(chatUnavailableHref(text, unavailableReason(created)));
  }
  scheduleInitialTurn(db, user.id, created.conversationId);
  const href = homeConversationHref(created.conversationId);
  const kind = formData.get("from") === "guest" ? "guest_handoff" : "home_composer";
  redirect(created.reused ? href : withChatStart(href, kind));
}

export type SendMessageStatus =
  | "queued"
  | "duplicate"
  | "busy"
  | "rate_limited"
  | "conversation_full"
  | "image_limit"
  | "consent_required"
  | "invalid_input"
  | "invalid_type"
  | "too_large"
  | "unprocessable"
  | "invalid_option"
  | "not_found"
  | "unavailable"
  | "session_expired"
  | "error";

/** Istemciden gelen her sey `unknown` sayilir. */
function parseRequest(raw: unknown): ChatInputRequest | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  if (value.kind === "text" && typeof value.text === "string") {
    return {
      kind: "text",
      text: value.text,
      ...(typeof value.questionId === "string" ? { questionId: value.questionId } : {}),
    };
  }
  if (
    value.kind === "option" &&
    typeof value.questionId === "string" &&
    typeof value.value === "string"
  ) {
    const values = Array.isArray(value.values)
      ? value.values.filter((v): v is string => typeof v === "string").slice(0, 6)
      : undefined;
    return {
      kind: "option",
      questionId: value.questionId,
      value: value.value,
      ...(values && values.length > 1 ? { values } : {}),
    };
  }
  if (value.kind === "skip" && typeof value.questionId === "string") {
    return { kind: "skip", questionId: value.questionId };
  }
  return null;
}

/**
 * Kullanici mesajini kaydeder (model cagrisi yok). Karar 0091: `photo` verilirse
 * (`FormData{photo}`) gorsel AYNI mesajin eki olur ve mevcut konusmaya eklenir; metin,
 * secenek ve atla yolu ayni kalir. Gorsel burada dogrulanir ve on islenir.
 */
export async function sendMessageAction(
  conversationId: string,
  request: unknown,
  requestKey: string,
  photo?: FormData,
  viewTab?: unknown,
): Promise<{ status: SendMessageStatus; error?: PublicError }> {
  const user = await verifySession();
  // Oturum yok/bitti: kullanici girdisi istemcide durur, yeniden giris istenir.
  if (!user && isChatDiscoveryEnabled())
    return { status: "session_expired", error: SESSION_EXPIRED };
  if (!isChatDiscoveryEnabled() || !user || !canAccessProduct(user)) {
    return { status: "unavailable" };
  }
  const parsed = parseRequest(request);
  if (!parsed || typeof conversationId !== "string" || !isUuid(conversationId)) {
    return { status: "invalid_input" };
  }
  let attachment: ChatAttachmentInput | undefined;
  if (photo !== undefined) {
    // Bayrak kapaliyken gorsel hicbir kosulda islenmez ya da eski aramaya dusulmez.
    if (!isChatImageEnabled()) return { status: "unavailable" };
    // Karar 0101: acik riza yoksa gorsel islenmez (istemci kapisi savunma derinligi degildir, asil kapi budur).
    if (!(await hasChatImageConsent(getDatabase(), user.id))) return { status: "consent_required" };
    const prepared = await prepareChatImage(photo instanceof FormData ? photo.get("photo") : null, {
      userId: user.id,
    });
    if (!prepared.ok) return { status: prepared.status };
    attachment = prepared.attachment;
  }
  let result: Awaited<ReturnType<typeof submitUserMessage>>;
  try {
    result = await submitUserMessage(getDatabase(), {
      userId: user.id,
      conversationId,
      request: parsed,
      requestKey: typeof requestKey === "string" ? requestKey : undefined,
      ...(attachment ? { attachment } : {}),
      ...(parseViewTab(viewTab) ? { viewTab: parseViewTab(viewTab) } : {}),
    });
  } catch (error) {
    // Neden sunucuda siniflanir ve loglanir; istemciye yalnizca kod + referans doner.
    return { status: "error", error: actionError(error, "sohbet.send") };
  }
  return { status: result.status === "queued" ? "queued" : result.status };
}

export type RunTurnStatus =
  | "answered"
  | "busy"
  | "idle"
  | "not_found"
  | "provider_error"
  | "session_expired"
  | "unavailable";

/**
 * Cevaplanmamis son mesaji yorumlar (kurtarma yolu: normal yolda ilk tur
 * `startChatBootstrapAction`ın `after()` isi ile baslar). Tekrar-guvenlidir:
 * ayni anda ikinci cagri `busy`, cevap yazildiktan sonra `idle` doner.
 * `preview`: yazilan cevabin kisa on izlemesi; kalici kayit sunucudadir.
 */
export async function runTurnAction(
  conversationId: string,
): Promise<{ status: RunTurnStatus; preview?: AssistantPreview; error?: PublicError }> {
  const user = await verifySession();
  if (!user && isChatDiscoveryEnabled())
    return { status: "session_expired", error: SESSION_EXPIRED };
  if (!isChatDiscoveryEnabled() || !user || !canAccessProduct(user)) {
    return { status: "unavailable" };
  }
  if (typeof conversationId !== "string" || !isUuid(conversationId)) {
    return { status: "not_found" };
  }
  let interpreter: ReturnType<typeof getChatInterpreter>;
  try {
    interpreter = getChatInterpreter();
  } catch {
    // Anahtar tanimsiz: yapilandirma hatasi, kullaniciya "tekrar dene" gosterilir.
    return { status: "provider_error" };
  }
  let detailed: Awaited<ReturnType<typeof processPendingTurnDetailed>>;
  try {
    detailed = await processPendingTurnDetailed(getDatabase(), {
      userId: user.id,
      conversationId,
      interpreter,
    });
  } catch (error) {
    return { status: "provider_error", error: actionError(error, "sohbet.turn") };
  }
  const { result, preview } = detailed;
  if (result.status === "provider_error") {
    // Saglayici hata kodu turda zaten kaydedildi; bilinmiyorsa neden uydurulmaz.
    const error = errorFromLlmCode(result.code);
    return error ? { status: "provider_error", error } : { status: "provider_error" };
  }
  if (result.status === "answered") {
    after(() => executeResearch(getDatabase(), { userId: user.id, conversationId }));
  }
  return preview ? { status: result.status, preview } : { status: result.status };
}

export type TurnWaitState = "answered" | "in_flight" | "pending" | "not_found" | "unavailable";

/** Hafif durum sorgusu (sahiplik sorguda): istemci `after()` turunu bu eylemle bekler. */
export async function getTurnStatusAction(
  conversationId: string,
): Promise<{ state: TurnWaitState; preview?: AssistantPreview; error?: PublicError }> {
  const user = await verifySession();
  if (!user && isChatDiscoveryEnabled()) return { state: "unavailable", error: SESSION_EXPIRED };
  if (!isChatDiscoveryEnabled() || !user || !canAccessProduct(user)) {
    return { state: "unavailable" };
  }
  if (typeof conversationId !== "string" || !isUuid(conversationId)) {
    return { state: "not_found" };
  }
  let status: Awaited<ReturnType<typeof getTurnStatus>>;
  try {
    status = await getTurnStatus(getDatabase(), { userId: user.id, conversationId });
  } catch (error) {
    return { state: "unavailable", error: actionError(error, "sohbet.status") };
  }
  return status.state === "answered"
    ? { state: "answered", preview: status.preview }
    : { state: status.state };
}

export type NewTabChatResult =
  /** Sohbet olustu; ana sayfa `/?s=<id>`ye gecer (karar 0204). */
  | { status: "created"; href: string }
  /**
   * Sohbet kullanilamiyor ya da tavan (yalniz metin): ana sayfa nedeni soyleyen bildirime gider,
   * mesaj kutuda korunur; arama calistirilmaz (karar 0299).
   */
  | { status: "fallback"; href: string }
  | { status: "error" }
  /**
   * Karar 0091, yalniz GORSELLI mesaj: eski aramaya dusulmez, kullanici sohbet icinde hatayi
   * gorur ve tekrar dener. Metin mesajinda bu durumlar yukaridaki `fallback`/`error` ile ayni kalir.
   */
  | {
      status: "image_rejected";
      reason: "invalid_type" | "too_large" | "unprocessable" | "invalid_input";
    }
  | { status: "rate_limited" | "unavailable" | "login_required" | "consent_required" };

interface NewChatSubmission {
  text: string;
  /** `FormData.photo`; yoksa `null`. Gecerlilik `prepareChatImage`te denetlenir. */
  image: unknown;
  requestKey: string | undefined;
  /** Gorsel gonderildi ama istek anahtari gecersiz. */
  invalidKey: boolean;
}

/**
 * Metin-only: duz metin (onceki sozlesme, degismedi). Gorselli: `FormData{q, photo, requestKey}`.
 * Ikisi de ayni eylemden ayni hatta gecer (karar 0091).
 */
function readNewChatSubmission(input: unknown): NewChatSubmission {
  if (typeof input === "string") {
    return {
      text: cleanSubmissionText(input),
      image: null,
      requestKey: undefined,
      invalidKey: false,
    };
  }
  if (input instanceof FormData) {
    const photo = input.get("photo");
    const key = input.get("requestKey");
    const hasKey = isValidRequestKey(key);
    return {
      text: cleanSubmissionText(input.get("q")),
      image: photo,
      requestKey: hasKey ? key : undefined,
      invalidKey: photo !== null && !hasKey,
    };
  }
  return { text: "", image: null, requestKey: undefined, invalidKey: false };
}

/**
 * Yeni sekme (`/sohbet/yeni`) acilista cagirir: sohbeti ve ilk mesaji TEK islemde
 * olusturur, kimligi hemen dondurur; ilk turu (Gemini) yanit gittikten SONRA
 * `after()` ile baslatir. Ilk tur eskiden gezinme + SSR + hydration + ikinci
 * sunucu eylemi sonrasi basliyordu. `after()` ayni `processPendingTurn`i
 * kullanir: kira (`processing_until`) ayni anda ikinci Gemini cagrisini
 * engeller; is dusse istemci kurtarma yolu (`runTurnAction`) devralir.
 * Gemini bu eylemin yanitini ve DB islemini BEKLETMEZ.
 *
 * Karar 0091: mesaj metin, gorsel ya da ikisi birden olabilir; hepsi bu hattan gecer.
 * Gorselli mesajda bayrak/oturum yoksa `/ara`ya dusulmez (eski gorsel arama kalkti).
 */
export async function startChatBootstrapAction(input: unknown): Promise<NewTabChatResult> {
  const timer = createChatTimer();
  const submission = readNewChatSubmission(input);
  const hasImage = submission.image !== null && submission.image !== undefined;
  const message = submission.text;
  if (!message && !hasImage) return { status: "error" };
  const user = await timer.time("session", () => verifySession());

  let attachment: ChatAttachmentInput | undefined;
  if (hasImage) {
    if (!user) return { status: "login_required" };
    if (!isChatDiscoveryEnabled() || !isChatImageEnabled() || !canAccessProduct(user)) {
      return { status: "unavailable" };
    }
    if (!(await hasChatImageConsent(getDatabase(), user.id))) return { status: "consent_required" };
    if (submission.invalidKey) return { status: "image_rejected", reason: "invalid_input" };
    const prepared = await prepareChatImage(submission.image, { userId: user.id });
    if (!prepared.ok) {
      if (prepared.status === "rate_limited") return { status: "rate_limited" };
      return prepared.status === "error"
        ? { status: "error" }
        : { status: "image_rejected", reason: prepared.status };
    }
    attachment = prepared.attachment;
  } else if (!isChatDiscoveryEnabled() || !canAccessProduct(user)) {
    return { status: "fallback", href: chatUnavailableHref(message, "unavailable") };
  } else if (!user) {
    return { status: "fallback", href: chatUnavailableHref(message, "session") };
  }
  if (!user) return { status: "error" };

  const db = getDatabase();
  let created: Awaited<ReturnType<typeof createConversation>>;
  try {
    created = await timer.time("create_conversation", () =>
      createConversation(db, {
        userId: user.id,
        message,
        // Gorselli gonderim kendi anahtarini tasir; metin-yalniz yolda anahtar yoksa ortuk anahtar.
        requestKey: submission.requestKey ?? implicitRequestKey(user.id, message),
        ...(attachment ? { attachment } : {}),
      }),
    );
  } catch (error) {
    // Metin yolu onceki gibi hatayi iletir; yalniz gorselli gonderimde sabit kod doner.
    if (!attachment) throw error;
    return { status: "error" };
  }
  logChatTimings("create", created.status, timer.finish());
  if (created.status !== "created") {
    if (created.status === "rate_limited") {
      return attachment
        ? { status: "rate_limited" }
        : { status: "fallback", href: chatUnavailableHref(message, unavailableReason(created)) };
    }
    return { status: "error" };
  }
  const { conversationId } = created;
  scheduleInitialTurn(db, user.id, conversationId);
  const href = homeConversationHref(conversationId);
  if (created.reused) return { status: "created", href };
  return {
    status: "created",
    href: withChatStart(href, attachment ? "home_image" : "home_composer"),
  };
}

/**
 * "Bu yardimci oldu mu?" oyu (karar 0075, 0079). Olumsuz oy yalnizca Gonder ile gelir;
 * neden/yorum istege baglidir. Sahiplik ve dogrulama cekirdekte; burada oturum + oran siniri.
 * Analitik olayi uretmez.
 */
export async function submitResultFeedbackAction(
  conversationId: string,
  messageSeq: number,
  helpful: boolean,
  details?: { reasons?: string[]; comment?: string },
): Promise<{ status: "saved" | "not_found" | "invalid" | "unavailable" | "rate_limited" }> {
  const user = await verifySession();
  if (!isChatDiscoveryEnabled() || !user || !canAccessProduct(user)) {
    return { status: "unavailable" };
  }
  if (typeof conversationId !== "string" || typeof helpful !== "boolean") {
    return { status: "invalid" };
  }
  try {
    if (!(await consumeChatFeedbackQuota(user.id))) return { status: "rate_limited" };
  } catch (error) {
    // Redis yok: yazma yolu fail-closed (sohbet etkilenmez).
    if (isRedisUnavailableError(error)) return { status: "unavailable" };
    throw error;
  }
  const status = await setResultFeedback(getDatabase(), {
    userId: user.id,
    conversationId,
    messageSeq: Number(messageSeq),
    helpful,
    reasons: details?.reasons,
    comment: details?.comment,
  });
  // Puan 5 dakikalik eslemeyi beklemez; puan hatasi oyu bozmaz.
  if (status === "saved") await syncMp(getDatabase(), user.id, { force: true }).catch(() => {});
  return { status };
}

/**
 * Değerlendirme metnine verilen AYRI oy (karar 0202). Ürün sonuçlarının oyuyla aynı oturum,
 * özellik ve oran sınırı; sahiplik ve doğrulama çekirdekte. Analitik olayı üretmez.
 */
export async function submitExplanationFeedbackAction(
  conversationId: string,
  messageSeq: number,
  helpful: boolean,
  details?: { reasons?: string[]; comment?: string },
): Promise<{ status: "saved" | "not_found" | "invalid" | "unavailable" | "rate_limited" }> {
  const user = await verifySession();
  if (!isChatDiscoveryEnabled() || !isChatUxV2Enabled() || !user || !canAccessProduct(user)) {
    return { status: "unavailable" };
  }
  if (typeof conversationId !== "string" || typeof helpful !== "boolean") {
    return { status: "invalid" };
  }
  try {
    if (!(await consumeChatFeedbackQuota(user.id))) return { status: "rate_limited" };
  } catch (error) {
    if (isRedisUnavailableError(error)) return { status: "unavailable" };
    throw error;
  }
  return {
    status: await setExplanationFeedback(getDatabase(), {
      userId: user.id,
      conversationId,
      messageSeq: Number(messageSeq),
      helpful,
      reasons: details?.reasons,
      comment: details?.comment,
    }),
  };
}

export type RestoreSearchStatus =
  | "restored"
  | "already_current"
  | "busy"
  | "rate_limited"
  | "conversation_full"
  | "not_found"
  | "unavailable";

/**
 * "Bu aramaya dön" (karar 0199): konusmanin eski bir arama mesajinin SAKLI niyetini yeni tur
 * olarak yeniden arar. Istemci yalnizca sohbet kimligi, mesaj sirasi ve tekillestirme anahtari
 * gonderir; niyet sunucuda sahibin kendi konusmasindan okunur. Model cagrilmaz.
 */
export async function restoreSearchAction(
  conversationId: string,
  messageSeq: number,
  requestKey: string,
): Promise<{ status: RestoreSearchStatus }> {
  const user = await verifySession();
  if (!isChatDiscoveryEnabled() || !user || !canAccessProduct(user)) {
    return { status: "unavailable" };
  }
  if (
    typeof conversationId !== "string" ||
    !isUuid(conversationId) ||
    !Number.isInteger(messageSeq) ||
    messageSeq < 1 ||
    typeof requestKey !== "string" ||
    !isValidRequestKey(requestKey)
  ) {
    return { status: "not_found" };
  }
  try {
    const result = await restoreSearch(getDatabase(), {
      userId: user.id,
      conversationId,
      messageSeq,
      requestKey,
    });
    switch (result.status) {
      case "restored":
      case "already_current":
      case "busy":
      case "rate_limited":
      case "conversation_full":
        return { status: result.status };
      case "duplicate":
        // Ayni tiklama zaten islendi (cift tiklama): kullaniciya basari gibi gorunur.
        return { status: "restored" };
      default:
        return { status: "not_found" };
    }
  } catch (error) {
    if (isRedisUnavailableError(error)) return { status: "unavailable" };
    console.error("[sohbet] restore failed", error instanceof Error ? error.name : "unknown");
    return { status: "unavailable" };
  }
}

export type ChatActionStatus =
  | "applied"
  | "busy"
  | "rate_limited"
  | "conversation_full"
  | "stale"
  | "rejected"
  | "unavailable";

/**
 * Yapılandırılmış aksiyon (karar 0233, `CHAT_TURN_V3`): çip metne çevrilip modele gitmez. İstemci
 * yalnızca zarfı ve tekilleştirme anahtarını gönderir; doğrulama ve niyet güncellemesi çekirdekte
 * (`submitChatAction`). Görünüm ve ürün aracı aksiyonları bu yoldan gelmez (`rejected`).
 */
export async function sendChatActionAction(
  conversationId: string,
  envelope: unknown,
  requestKey: string,
): Promise<{ status: ChatActionStatus }> {
  const user = await verifySession();
  if (!isChatDiscoveryEnabled() || !isChatTurnV3Enabled() || !user || !canAccessProduct(user)) {
    return { status: "unavailable" };
  }
  if (
    typeof conversationId !== "string" ||
    !isUuid(conversationId) ||
    typeof requestKey !== "string" ||
    !isValidRequestKey(requestKey)
  ) {
    return { status: "rejected" };
  }
  try {
    const result = await submitChatAction(getDatabase(), {
      userId: user.id,
      conversationId,
      envelope,
      requestKey,
    });
    switch (result.status) {
      case "applied":
      case "duplicate":
        // Aynı tıklama zaten işlendi (çift tıklama): kullanıcıya başarı gibi görünür.
        return { status: "applied" };
      case "busy":
      case "rate_limited":
      case "conversation_full":
        return { status: result.status };
      case "rejected":
        return { status: result.reason === "stale" ? "stale" : "rejected" };
      case "disabled":
        return { status: "unavailable" };
      default:
        return { status: "rejected" };
    }
  } catch (error) {
    if (isRedisUnavailableError(error)) return { status: "unavailable" };
    console.error("[sohbet] action failed", error instanceof Error ? error.name : "unknown");
    return { status: "unavailable" };
  }
}

/**
 * "Tekrar dene" (karar 0346): arama burada koşmaz ve model çağrılmaz; başarısız görünüm yeniden
 * aranabilir diye işaretlenir, sonraki render onu sıradaki farklı stratejiyle talep eder. Sahiplik,
 * deneme tavanı ve çift tıklama çekirdekte, satır kilidi altında denetlenir.
 */
export async function retryChatSearchAction(
  conversationId: string,
  messageSeq: number,
  tab: string,
): Promise<{ status: SearchRetryStatus | "unavailable" }> {
  const user = await verifySession();
  if (!isChatDiscoveryEnabled() || !isChatTurnV3Enabled() || !user || !canAccessProduct(user)) {
    return { status: "unavailable" };
  }
  if (
    typeof conversationId !== "string" ||
    !isUuid(conversationId) ||
    !Number.isInteger(messageSeq) ||
    messageSeq < 2 ||
    typeof tab !== "string" ||
    !/^[a-z_]{1,24}$/.test(tab)
  ) {
    return { status: "not_found" };
  }
  try {
    const status = await requestSearchRetry(getDatabase(), {
      userId: user.id,
      conversationId,
      messageSeq,
      tab,
    });
    return { status };
  } catch (error) {
    console.error("[sohbet] retry failed", error instanceof Error ? error.name : "unknown");
    return { status: "unavailable" };
  }
}

export type ChatLinkPollState = "pending" | "done" | "unavailable";

/**
 * Link incelemesi bitti mi? (karar 0090). Istemci yalnizca sohbet kimligi ve mesaj
 * sirasini gonderir; `requestId` sahibin kendi mesajindan okunur (baskasinin
 * istegi sorgulanamaz). Durum okuma cekirdekte (`getChatLinkView`: hak uzlasmasi
 * dahil). Sonucu sunucu bileseni cizer; burada yalnizca sabit durum kodu doner.
 */
export async function pollChatLinkAction(
  conversationId: string,
  messageSeq: number,
): Promise<{ state: ChatLinkPollState }> {
  const user = await verifySession();
  if (!isChatDiscoveryEnabled() || !isChatLinkEnabled() || !user || !canAccessProduct(user)) {
    return { state: "unavailable" };
  }
  if (!isFeatureUser("CHAT_LINK_USERS", user.id)) return { state: "unavailable" };
  if (typeof conversationId !== "string" || !isUuid(conversationId)) {
    return { state: "unavailable" };
  }
  if (!Number.isInteger(messageSeq) || messageSeq < 1) return { state: "unavailable" };
  const db = getDatabase();
  const view = await loadConversation(db, { userId: user.id, conversationId });
  const message = view?.messages.find((m) => m.seq === messageSeq);
  if (message?.kind !== "notice" || !message.link) return { state: "unavailable" };
  const linkView = await getChatLinkView(db, message.link);
  return { state: linkView.state === "pending" ? "pending" : "done" };
}

/**
 * Karar 0101: sohbet gorsel eki icin acik riza karari (kabul ya da geri cekme). Kendi oturum ve
 * bayrak denetimini yapar; yanit yalnizca sabit durum kodu tasir. Karar kullanici basina en cok
 * bir satir degisikligidir (degismeyen karar satir yazmaz), bu yuzden ayri kota gerekmez.
 */
export async function setChatImageConsentAction(
  granted: boolean,
): Promise<{ status: "saved" | "unavailable" }> {
  if (typeof granted !== "boolean") return { status: "unavailable" };
  const user = await verifySession();
  if (!user || !isChatDiscoveryEnabled() || !isChatImageEnabled() || !canAccessProduct(user)) {
    return { status: "unavailable" };
  }
  try {
    await recordChatImageConsent(getDatabase(), {
      userId: user.id,
      granted,
      source: "chat_image_prompt",
    });
  } catch {
    return { status: "unavailable" };
  }
  return { status: "saved" };
}

/** Karar 0101: rizayi geri cekme HER ZAMAN calisir (bayrak kapaliyken de); yalniz oturum ister. */
export async function withdrawChatImageConsentAction(): Promise<{
  status: "saved" | "unavailable";
}> {
  const user = await verifySession();
  if (!user) return { status: "unavailable" };
  try {
    await recordChatImageConsent(getDatabase(), {
      userId: user.id,
      granted: false,
      source: "account_settings",
    });
  } catch {
    return { status: "unavailable" };
  }
  return { status: "saved" };
}

/**
 * Sohbet paylasim baglantisi (karar 0256). Oturum, urun erisimi, bayrak ve sahiplik burada
 * ve cekirdekte denetlenir; yanit yalnizca sabit durum kodlari ve yol tasir (sohbet metni donmez).
 * Analitik olayi uretmez.
 */
export async function createChatShareAction(
  conversationId: string,
): Promise<
  | { status: "ok"; path: string; sharedCount: number; totalCount: number }
  | { status: "unavailable" | "not_found" | "rate_limited" | "invalid" }
> {
  const user = await verifySession();
  if (!isChatShareEnabled() || !user || !canAccessProduct(user)) return { status: "unavailable" };
  if (!isFeatureUser("CHAT_SHARE_USERS", user.id)) return { status: "unavailable" };
  if (typeof conversationId !== "string" || !isUuid(conversationId)) return { status: "invalid" };
  const result = await createShareLink(getDatabase(), { userId: user.id, conversationId });
  if (result.status !== "ok") return { status: result.status };
  return {
    status: "ok",
    path: `/paylas/sohbet/${result.token}`,
    sharedCount: result.sharedCount,
    totalCount: result.totalCount,
  };
}

/** Karar 0284: sahibin ACIK eylemi; sonradan eklenen mesajlari mevcut baglantiya dahil eder. */
export async function extendChatShareAction(
  conversationId: string,
): Promise<{ status: "updated" | "unavailable" | "invalid" }> {
  const user = await verifySession();
  if (!isChatShareEnabled() || !user || !canAccessProduct(user)) return { status: "unavailable" };
  if (!isFeatureUser("CHAT_SHARE_USERS", user.id)) return { status: "unavailable" };
  if (typeof conversationId !== "string" || !isUuid(conversationId)) return { status: "invalid" };
  const result = await extendShareLink(getDatabase(), { userId: user.id, conversationId });
  return { status: result.updated ? "updated" : "unavailable" };
}

export async function revokeChatShareAction(
  conversationId: string,
): Promise<{ status: "revoked" | "unavailable" | "invalid" }> {
  const user = await verifySession();
  if (!isChatShareEnabled() || !user || !canAccessProduct(user)) return { status: "unavailable" };
  if (typeof conversationId !== "string" || !isUuid(conversationId)) return { status: "invalid" };
  await revokeShareLink(getDatabase(), { userId: user.id, conversationId });
  return { status: "revoked" };
}

/**
 * Karar 0322 (Faz C-2): internetten gelen bir ürünün mağaza bağlantısını TIKLAMA ANINDA çözümler. Oturum, ürün
 * erişimi, sohbet sahipliği ve bayrak burada denetlenir; sağlayıcı kapıları (bayrak, kota, bütçe) çekirdektedir.
 * Referans yalnız bu sohbetin oturum deposunda aranır. Yanıt serileştirilebilir sabit durum + metin taşır.
 */
export async function resolveChatLiveLinkAction(
  conversationId: string,
  ref: string,
): Promise<LiveLinkResult> {
  const unavailable: LiveLinkResult = {
    status: "disabled",
    goPath: null,
    seller: null,
    currentPriceKurus: null,
    priceChanged: false,
    priceDeltaKurus: null,
    campaignDiscountKurus: null,
    outOfStock: false,
    warnings: [],
    alternatives: [],
    otherColorCount: 0,
    excludedCount: 0,
    condition: null,
    message: "İnternet araması şu an kullanılamıyor.",
  };
  const user = await verifySession();
  if (
    !user ||
    !isChatDiscoveryEnabled() ||
    !isChatLiveEnabledFor(user.id) ||
    !canAccessProduct(user)
  ) {
    return unavailable;
  }
  if (typeof conversationId !== "string" || !isUuid(conversationId)) return unavailable;
  if (typeof ref !== "string") return unavailable;
  const db = getDatabase();
  // Sahiplik: sohbet bu kullanıcıya ait değilse hiçbir şey okunmaz.
  const view = await loadConversation(db, { userId: user.id, conversationId });
  if (!view) return unavailable;
  try {
    return await resolveLiveChatLink(
      db,
      { userId: user.id, conversationId, ref },
      { store: defaultLiveSessionStore() },
    );
  } catch {
    return {
      ...unavailable,
      status: "error",
      message: "Mağaza bağlantısı çözümlenemedi. Tekrar deneyebilirsin.",
    };
  }
}
