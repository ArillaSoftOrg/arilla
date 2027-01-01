/**
 * Sohbet uçları (karar 0345). `sohbet/actions.ts` ile aynı kapılar ve aynı core çağrıları;
 * fark yalnız kimliğin Bearer olması ve yanıtın JSON olması.
 */
import { createHash } from "node:crypto";
import {
  adaptConversation,
  type ChatAttachmentInput,
  type ChatInputRequest,
  CLIENT_HEADER,
  canAccessProduct,
  cancelResearch,
  cleanSubmissionText,
  createConversation,
  defaultLiveSessionStore,
  deleteConversation,
  executeResearch,
  fetchLiveChatImage,
  getChatInterpreter,
  getTurnStatus,
  hasChatImageConsent,
  hasMobileAiConsent,
  isChatDiscoveryEnabled,
  isChatImageEnabled,
  isChatLiveEnabledFor,
  isChatLiveImagesEnabled,
  isChatProgressEnabled,
  isChatResearchEnabled,
  isChatSseEnabled,
  isChatTurnV3Enabled,
  isRedisUnavailableError,
  isSharedTurnWorkEnabled,
  isUuid,
  isValidRequestKey,
  listChatHistory,
  loadChatAttachment,
  loadConversation,
  parseMobileClient,
  prepareChatImage,
  processPendingTurn,
  processPendingTurnDetailed,
  processTurnAndResearch,
  readResearchProgress,
  renameConversation,
  requestSearchRetry,
  resolveLiveChatLink,
  type SessionUser,
  submitChatAction,
  submitUserMessage,
  turnStageLabel,
} from "@arilla/core";
import { progressLabelOf } from "@arilla/core/chat-progress";
import { getDatabase } from "@arilla/db";
import { after } from "next/server";
import { progressEvent, progressStream } from "../../../sohbet/[id]/olaylar/progress-stream.ts";
import { turnEventStream } from "../../../sohbet/[id]/olaylar/stream.ts";
import { loadMobileConversation } from "./feed.ts";
import { fail, json, notFound, readJson, readSubmission } from "./http.ts";

function scheduleTurn(userId: number, conversationId: string): void {
  try {
    const interpreter = getChatInterpreter();
    after(async () => {
      const input = { userId, conversationId, interpreter };
      // Karar 0390: web gibi, araştırma da sunucuda başlar.
      await (isSharedTurnWorkEnabled() ? processTurnAndResearch : processPendingTurn)(
        getDatabase(),
        input,
      );
    });
  } catch {
    // Kurtarma yolu (`run`) devralır.
  }
}

/** Model çağrısı başlatan her uç önce sunucuda kayıtlı izni arar (karar 0403). */
async function consentMissing(userId: number): Promise<Response | null> {
  return (await hasMobileAiConsent(getDatabase(), userId)) ? null : fail(409, "consent_required");
}

/** Fotoğraf: web ile aynı sıra — bayrak, açık rıza, sonra ön işleme. */
async function prepareAttachment(
  userId: number,
  photo: File,
): Promise<ChatAttachmentInput | Response> {
  if (!isChatImageEnabled()) return fail(409, "unavailable");
  if (!(await hasChatImageConsent(getDatabase(), userId))) return fail(409, "consent_required");
  const prepared = await prepareChatImage(photo, { userId });
  if (!prepared.ok) return fail(prepared.status === "rate_limited" ? 429 : 422, prepared.status);
  return prepared.attachment;
}

export async function listChats(request: Request, user: SessionUser): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const page = await listChatHistory(getDatabase(), user.id, {
    q: params.get("q") ?? "",
    page: Number.parseInt(params.get("page") ?? "1", 10) || 1,
  });
  return json({
    page: page.page,
    pageCount: page.pageCount,
    items: page.items.map((item) => ({
      id: item.id,
      title: item.title,
      lastMessageAt: item.lastMessageAt.toISOString(),
      imageUrl: item.imageUrl,
    })),
  });
}

export async function renameChat(
  request: Request,
  user: SessionUser,
  conversationId: string,
): Promise<Response> {
  const title = (await readJson(request))?.title;
  if (typeof title !== "string") return fail(400, "invalid_input");
  const result = await renameConversation(getDatabase(), {
    userId: user.id,
    conversationId,
    title,
  });
  if (result === "not_found") return notFound();
  return result === "renamed" ? json({ status: "renamed" }) : fail(400, "invalid_input");
}

export async function deleteChat(user: SessionUser, conversationId: string): Promise<Response> {
  const deleted = await deleteConversation(getDatabase(), { userId: user.id, conversationId });
  return deleted ? json({ status: "deleted" }) : notFound();
}

export async function createChat(request: Request, user: SessionUser): Promise<Response> {
  if (!isChatDiscoveryEnabled()) return fail(409, "unavailable");
  const blocked = await consentMissing(user.id);
  if (blocked) return blocked;
  const submission = await readSubmission(request);
  if (!submission) return fail(400, "invalid_input");
  const message = cleanSubmissionText(submission.fields.message);
  const key = submission.fields.requestKey;
  if (typeof key !== "string" || !isValidRequestKey(key)) return fail(400, "invalid_input");
  if (!message && !submission.photo) return fail(400, "invalid_input");
  let attachment: ChatAttachmentInput | undefined;
  if (submission.photo) {
    const prepared = await prepareAttachment(user.id, submission.photo);
    if (prepared instanceof Response) return prepared;
    attachment = prepared;
  }
  const created = await createConversation(getDatabase(), {
    userId: user.id,
    message,
    requestKey: key,
    ...(attachment ? { attachment } : {}),
  });
  if (created.status !== "created") {
    return created.status === "rate_limited"
      ? fail(429, "rate_limited", created.window ?? "hour")
      : fail(409, created.status);
  }
  scheduleTurn(user.id, created.conversationId);
  return json({ id: created.conversationId }, 201);
}

export async function readChat(request: Request, user: SessionUser, id: string): Promise<Response> {
  const view = await loadMobileConversation(user, id);
  if (!view) return notFound();
  // Karar 0390: yalnız sunum uyarlanır; yetki ve içerik kararı başlığa bakmaz.
  return json(adaptConversation(view, parseMobileClient(request.headers.get(CLIENT_HEADER))));
}

function parseInput(raw: unknown): ChatInputRequest | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  if (value.kind === "text" && typeof value.text === "string") {
    return {
      kind: "text",
      text: value.text,
      ...(typeof value.questionId === "string" ? { questionId: value.questionId } : {}),
    };
  }
  if (value.kind === "skip" && typeof value.questionId === "string") {
    return { kind: "skip", questionId: value.questionId };
  }
  if (
    value.kind === "option" &&
    typeof value.questionId === "string" &&
    typeof value.value === "string"
  ) {
    const values = Array.isArray(value.values)
      ? value.values.filter((v): v is string => typeof v === "string").slice(0, 6)
      : [];
    return {
      kind: "option",
      questionId: value.questionId,
      value: value.value,
      ...(values.length > 1 ? { values } : {}),
    };
  }
  return null;
}

export async function sendMessage(
  request: Request,
  user: SessionUser,
  id: string,
): Promise<Response> {
  if (!isChatDiscoveryEnabled()) return fail(409, "unavailable");
  const blocked = await consentMissing(user.id);
  if (blocked) return blocked;
  const submission = await readSubmission(request);
  const parsed = parseInput(submission?.fields.request);
  const key = submission?.fields.requestKey;
  if (!submission || !parsed || typeof key !== "string" || !isValidRequestKey(key)) {
    return fail(400, "invalid_input");
  }
  let attachment: ChatAttachmentInput | undefined;
  if (submission.photo) {
    const prepared = await prepareAttachment(user.id, submission.photo);
    if (prepared instanceof Response) return prepared;
    attachment = prepared;
  }
  const result = await submitUserMessage(getDatabase(), {
    userId: user.id,
    conversationId: id,
    request: parsed,
    requestKey: key,
    ...(attachment ? { attachment } : {}),
  });
  if (result.status === "queued" || result.status === "duplicate") {
    scheduleTurn(user.id, id);
    return json({ status: result.status });
  }
  return json({ status: result.status }, result.status === "not_found" ? 404 : 409);
}

export async function turnStatus(user: SessionUser, id: string): Promise<Response> {
  const status = await getTurnStatus(getDatabase(), { userId: user.id, conversationId: id });
  return json({ state: status.state });
}

/** Kurtarma yolu: `after()` turu başlamadıysa istemci burayı çağırır (kira tekrar çağrıyı engeller). */
export async function runTurn(user: SessionUser, id: string): Promise<Response> {
  if (!isChatDiscoveryEnabled()) return fail(409, "unavailable");
  const blocked = await consentMissing(user.id);
  if (blocked) return blocked;
  let interpreter: ReturnType<typeof getChatInterpreter>;
  try {
    interpreter = getChatInterpreter();
  } catch {
    return json({ status: "provider_error" });
  }
  const { result } = await processPendingTurnDetailed(getDatabase(), {
    userId: user.id,
    conversationId: id,
    interpreter,
  });
  if (result.status === "answered" && isSharedTurnWorkEnabled()) {
    after(() => executeResearch(getDatabase(), { userId: user.id, conversationId: id }));
  }
  return json({ status: result.status });
}

export async function sendAction(
  request: Request,
  user: SessionUser,
  id: string,
): Promise<Response> {
  if (!isChatDiscoveryEnabled() || !isChatTurnV3Enabled()) return fail(409, "unavailable");
  const blocked = await consentMissing(user.id);
  if (blocked) return blocked;
  const body = await readJson(request);
  const key = body?.requestKey;
  if (!body || typeof key !== "string" || !isValidRequestKey(key)) return fail(400, "rejected");
  try {
    const result = await submitChatAction(getDatabase(), {
      userId: user.id,
      conversationId: id,
      envelope: body.envelope,
      requestKey: key,
    });
    if (result.status === "applied" || result.status === "duplicate") {
      return json({ status: "applied" });
    }
    const status =
      result.status === "rejected" && result.reason === "stale" ? "stale" : result.status;
    return json({ status }, 409);
  } catch (error) {
    if (isRedisUnavailableError(error)) return fail(503, "unavailable");
    throw error;
  }
}

export async function chatEvents(
  request: Request,
  user: SessionUser,
  id: string,
): Promise<Response> {
  // Karar 0374: `?ilerleme=1` süren işin anlık durumu (web ile aynı kapı ve akış).
  const progress = new URL(request.url).searchParams.get("ilerleme") === "1";
  if ((!progress && !isChatSseEnabled()) || !isChatDiscoveryEnabled()) return notFound();
  if (!progress) {
    return turnEventStream(request, user, id, (_kind, payload) => ({
      ...turnStageLabel(payload.stage),
    }));
  }
  if (!isUuid(id) || !isChatProgressEnabled(user.id)) return notFound();
  return progressStream(request, user, id, undefined, undefined, (seq, snapshot) =>
    progressEvent(seq, { ...snapshot, label: progressLabelOf(snapshot.stage) } as typeof snapshot),
  );
}

/** Web'deki "Tekrar dene" (karar 0346): arama burada koşmaz; görünüm yeniden aranabilir işaretlenir. */
export async function retrySearch(
  user: SessionUser,
  id: string,
  messageSeq: number,
): Promise<Response> {
  if (!isChatDiscoveryEnabled() || !isChatTurnV3Enabled() || !canAccessProduct(user)) {
    return notFound();
  }
  if (!isUuid(id) || messageSeq < 2) return notFound();
  const status = await requestSearchRetry(getDatabase(), {
    userId: user.id,
    conversationId: id,
    messageSeq,
    tab: "secilen",
  });
  return json({ status });
}

export async function research(request: Request, user: SessionUser, id: string): Promise<Response> {
  if (!isChatResearchEnabled(user.id)) return notFound();
  const seq = Number(new URL(request.url).searchParams.get("seq"));
  if (!Number.isInteger(seq) || seq < 1) return notFound();
  const input = { userId: user.id, conversationId: id, assistantSeq: seq };
  const db = getDatabase();
  if (request.method === "DELETE") {
    await cancelResearch(db, input);
    return json({ status: "cancelled" });
  }
  const progress = await readResearchProgress(db, input);
  if (!progress) return notFound();
  if (progress.status === "queued") after(() => executeResearch(db, input));
  return json({
    status: progress.status,
    events: progress.events.map((e) => ({ kind: e.kind, payload: e.payload })),
  });
}

export async function attachment(user: SessionUser, attachmentId: string): Promise<Response> {
  if (!isChatDiscoveryEnabled() || !isUuid(attachmentId)) return notFound();
  const file = await loadChatAttachment(getDatabase(), { userId: user.id, attachmentId });
  if (!file) return notFound();
  return new Response(new Uint8Array(file.data), {
    headers: {
      "Content-Type": file.mimeType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function liveImage(user: SessionUser, id: string, ref: string): Promise<Response> {
  if (!isChatDiscoveryEnabled() || !isChatLiveImagesEnabled()) return notFound();
  const view = await loadConversation(getDatabase(), { userId: user.id, conversationId: id });
  if (!view) return notFound();
  const result = await fetchLiveChatImage(
    { userId: user.id, conversationId: id, ref },
    { store: defaultLiveSessionStore() },
  );
  if (result.status !== "ok") return notFound();
  return new Response(new Uint8Array(result.body), {
    headers: {
      "Content-Type": result.contentType,
      "Cache-Control": "private, max-age=600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function liveLink(request: Request, user: SessionUser, id: string): Promise<Response> {
  if (!isChatDiscoveryEnabled() || !isChatLiveEnabledFor(user.id)) return notFound();
  const body = await readJson(request);
  if (typeof body?.ref !== "string") return fail(400, "invalid_input");
  const db = getDatabase();
  const view = await loadConversation(db, { userId: user.id, conversationId: id });
  if (!view) return notFound();
  return json(
    await resolveLiveChatLink(
      db,
      { userId: user.id, conversationId: id, ref: body.ref },
      { store: defaultLiveSessionStore() },
    ),
  );
}

/** Misafirden gelen sohbet anahtarı: aynı kullanıcı + aynı misafir araması ikinci sohbet açmaz. */
export function guestRequestKey(userId: number, query: string, steps: readonly string[]): string {
  return `guest-${createHash("sha256")
    .update(JSON.stringify([userId, query, steps]))
    .digest("hex")
    .slice(0, 40)}`;
}
