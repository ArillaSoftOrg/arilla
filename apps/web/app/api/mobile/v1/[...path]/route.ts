/**
 * Mobil API (karar 0345): tek giriş noktası. `MOBILE_API_ENABLED` kapalıyken her yol 404.
 * Kimlik yalnız Bearer; yanıtlar `private, no-store`.
 */
import { isMobileApiEnabled, isUuid, type SessionUser } from "@arilla/core";
import * as account from "../_lib/account.ts";
import * as catalog from "../_lib/catalog.ts";
import * as chat from "../_lib/chat.ts";
import { guestContinue, guestSearch } from "../_lib/guest.ts";
import { fail, notFound, sessionUser } from "../_lib/http.ts";
import * as settings from "../_lib/settings.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

type Handler = (request: Request, user: SessionUser, params: string[]) => Promise<Response>;
type PublicHandler = (
  request: Request,
  user: SessionUser | null,
  params: string[],
) => Response | Promise<Response>;

const ID = "([0-9a-fA-F-]{36})";

/** Oturumsuz çağrılabilen uçlar (misafir ve giriş). */
const PUBLIC: [string, RegExp, PublicHandler][] = [
  ["GET", /^config$/, (request) => account.config(request)],
  ["GET", /^auth\/start$/, (request) => account.authStart(request)],
  ["POST", /^auth\/exchange$/, (request) => account.authExchange(request)],
  ["POST", /^auth\/apple$/, (request) => account.authApple(request)],
  ["POST", /^guest\/search$/, (request) => guestSearch(request)],
  ["GET", /^discover$/, (_r, user) => catalog.discover(user)],
  ["GET", /^trends$/, () => catalog.trends()],
  ["GET", /^trends\/([a-z0-9-]{1,120})$/, (_r, _u, [slug = ""]) => catalog.trendDetail(slug)],
  [
    "GET",
    // Ürün adresi kaynak kimliğiyle bitebilir ve büyük harf taşır (`…-HBC000011L65U`).
    /^products\/([A-Za-z0-9-]{1,200})$/,
    (request, user, [slug = ""]) =>
      catalog.productDetail(slug, user, new URL(request.url).searchParams.get("boyut")),
  ],
  ["POST", /^exits$/, (request, user) => catalog.exit(request, user)],
];

const PRIVATE: [string, RegExp, Handler][] = [
  ["POST", /^auth\/sign-out$/, (request) => account.signOut(request)],
  ["GET", /^me$/, (_r, user) => account.me(user)],
  ["PATCH", /^me$/, (request, user) => settings.saveProfile(request, user)],
  ["DELETE", /^me$/, (request, user) => account.removeAccount(request, user)],
  ["GET", /^me\/settings$/, (_r, user) => settings.readSettings(user)],
  ["GET", /^me\/league$/, (_r, user) => account.league(user)],
  ["POST", /^me\/consents$/, (request, user) => settings.saveConsent(request, user)],
  ["DELETE", /^me\/history$/, (_r, user) => settings.removeHistory(user)],
  ["DELETE", /^me\/alerts\/(\d{1,12})$/, (_r, user, [id = ""]) => settings.removeAlert(user, id)],
  ["POST", /^me\/chat-image-consent$/, (request, user) => account.imageConsent(request, user)],
  ["POST", /^reports$/, (request, user) => account.report(request, user)],
  ["POST", /^problems$/, (request, user) => settings.reportProblem(request, user)],
  ["POST", /^guest\/continue$/, (request, user) => guestContinue(request, user)],
  ["GET", /^library$/, (request, user) => catalog.library(request, user)],
  ["GET", /^library\/ids$/, (request, user) => catalog.savedIds(request, user)],
  ["POST", /^library$/, (request, user) => catalog.save(request, user)],
  ["DELETE", /^library\/(\d{1,12})$/, (_r, user, [id = ""]) => catalog.removeFromLibrary(user, id)],
  ["GET", /^chats$/, (request, user) => chat.listChats(request, user)],
  ["POST", /^chats$/, (request, user) => chat.createChat(request, user)],
  ["DELETE", /^chats$/, (_r, user) => settings.removeAllChats(user)],
  ["GET", new RegExp(`^chats/${ID}$`), (r, user, [id = ""]) => chat.readChat(r, user, id)],
  ["PATCH", new RegExp(`^chats/${ID}$`), (r, u, [id = ""]) => chat.renameChat(r, u, id)],
  ["DELETE", new RegExp(`^chats/${ID}$`), (_r, u, [id = ""]) => chat.deleteChat(u, id)],
  ["POST", new RegExp(`^chats/${ID}/messages$`), (r, u, [id = ""]) => chat.sendMessage(r, u, id)],
  ["POST", new RegExp(`^chats/${ID}/actions$`), (r, u, [id = ""]) => chat.sendAction(r, u, id)],
  ["GET", new RegExp(`^chats/${ID}/status$`), (_r, u, [id = ""]) => chat.turnStatus(u, id)],
  ["POST", new RegExp(`^chats/${ID}/run$`), (_r, u, [id = ""]) => chat.runTurn(u, id)],
  [
    "POST",
    new RegExp(`^chats/${ID}/searches/(\\d{1,6})/retry$`),
    (_r, u, [id = "", seq = ""]) => chat.retrySearch(u, id, Number(seq)),
  ],
  ["GET", new RegExp(`^chats/${ID}/events$`), (r, u, [id = ""]) => chat.chatEvents(r, u, id)],
  ["GET", new RegExp(`^chats/${ID}/research$`), (r, u, [id = ""]) => chat.research(r, u, id)],
  ["DELETE", new RegExp(`^chats/${ID}/research$`), (r, u, [id = ""]) => chat.research(r, u, id)],
  ["POST", new RegExp(`^chats/${ID}/live-links$`), (r, u, [id = ""]) => chat.liveLink(r, u, id)],
  [
    "GET",
    new RegExp(`^chats/${ID}/live-images/([A-Za-z0-9_-]{1,64})$`),
    (_r, u, [id = "", ref = ""]) => chat.liveImage(u, id, ref),
  ],
  ["GET", new RegExp(`^attachments/${ID}$`), (_r, u, [id = ""]) => chat.attachment(u, id)],
];

async function handle(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  if (!isMobileApiEnabled()) return notFound();
  const path = (await context.params).path.join("/");
  try {
    for (const [method, pattern, handler] of PUBLIC) {
      const match = method === request.method ? pattern.exec(path) : null;
      if (match) {
        return await handler(request, await sessionUser(request), match.slice(1));
      }
    }
    for (const [method, pattern, handler] of PRIVATE) {
      const match = method === request.method ? pattern.exec(path) : null;
      if (!match) continue;
      const user = await sessionUser(request);
      if (!user) return fail(401, "unauthorized");
      const params = match.slice(1);
      // Sohbet ve ek kimlikleri kanonik UUID olmalı.
      if (pattern.source.includes(ID) && !isUuid(params[0] ?? "")) return notFound();
      return await handler(request, user, params);
    }
    return notFound();
  } catch (error) {
    // Yalnız sınıf adı: hata mesajı kullanıcı metni taşıyabilir.
    console.error("[mobil] request failed", error instanceof Error ? error.name : "unknown");
    return fail(500, "error");
  }
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const DELETE = handle;
