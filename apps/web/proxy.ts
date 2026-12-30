import { adminHostPolicy, publicOriginFor, routeAdminHost } from "@arilla/core/admin-host";
import { ADMIN_LOGIN_PAGE_PATH, adminLoginPath, isAdminPath } from "@arilla/core/admin-session";
import {
  ANONYMOUS_SESSION_COOKIE,
  anonymousSessionCookieOptions,
  newAnonymousSessionId,
  validAnonymousSessionId,
} from "@arilla/core/anonymous-session";
import { loginPathWithNext } from "@arilla/core/auth-redirect";
import {
  canonicalLinkSearchHref,
  checkLinkSearchUrl,
  isLinkSearchInput,
  LINK_SEARCH_PATH,
} from "@arilla/core/link-input";
import { bypassMaintenance, isBlocked } from "@arilla/core/maintenance";
import { MAINTENANCE_HEADERS, maintenanceDocument } from "@arilla/core/maintenance-document";
import { readSystemStatus } from "@arilla/core/maintenance-service";
import { NOT_FOUND_HEADERS, notFoundDocument } from "@arilla/core/not-found-document";
import { isProductOpen, isPublicProductPath } from "@arilla/core/product-access";
import { renewSessionExpiry } from "@arilla/core/session";
import { getDatabase } from "@arilla/db";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { ADMIN_PATH_HEADER } from "./app/lib/admin-path-header.ts";
import { SESSION_COOKIE, sessionCookieOptions } from "./app/lib/session-cookie-options.ts";

/** `/yonetim/giris` yönetim kabuğunun (ve yetki kapısının) DIŞINDA çizilir. */
const ADMIN_LOGIN_PAGE = "/giris/yonetim";

const USER_ROUTE_PREFIXES = ["/hesap", "/kaydettiklerim", "/alarmlar", "/gecmis"];

/**
 * `middleware.ts` DEĞİL - Next 16'da bu dosya adı deprecated, `proxy.ts`
 * oldu (bkz. node_modules/next/dist/docs/.../file-conventions/proxy.md).
 *
 * Dört bağımsız görev, tek dosyada matcher paylaştıkları için:
 *
 * 0. Yönetim ana makinesi (karar 0056): `ADMIN_HOST` tanımlıysa konsol
 *    yalnızca orada açılır; oradaki public yollar public siteye, public
 *    sitedeki `/yonetim*` oraya gider. Tanımsızken hiçbir şey değişmez.
 *    Matcher bu yüzden geniştir (dosyalar ve `_next` hariç her yol); diğer
 *    görevler yalnızca kendi yollarına bakar.
 * 1. `/yonetim/*`, `/hesap/*`, `/kaydettiklerim`, `/alarmlar`, `/gecmis`:
 *    yalnızca iyimser kontrol - `session` çerezi yoksa `/giris`'e
 *    yönlendirir. Veritabanına gitmez, rolü doğrulamaz - gerçek kontrol
 *    `app/lib/dal.ts`'teki `requireCapability`/`requireUser` her sayfa, route
 *    handler ve server action'da tekrar yapılır (Next'in kendi rehberi:
 *    proxy tek başına yeterli değil).
 * 2. `/ara/*`: decision 0002'nin sorgu sayacı `session_id`'ye bağlı
 *    (`packages/core/src/auth/search-wall.ts`). Bu çerez `/git/[offerId]/
 *    route.ts`'te zaten var ama yalnızca o rotaya girildiğinde oluşuyor;
 *    `/ara`'ya hiç `/git`'e uğramadan gelen bir ziyaretçi için burada da
 *    garanti edilir. Aynı istekte okunamaz (Next: Server Component render
 *    sırasında çerez YAZILAMAZ) - yalnızca bir SONRAKİ istekte sayaç
 *    çalışmaya başlar; bu, "en az 2-3 sorgu" eşiğiyle zaten uyumludur.
 * 3. `/ara?q=https://...`: arama kutusuna yapıştırılan ürün linki metin
 *    aramasına gitmez, kanonik link araması adresine yönlendirilir
 *    (docs/decisions/0035). Ana sayfa ve /ara formları aynı GET'i yapar;
 *    tek yakınsama noktası burası.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const response = await route(request);
  await slideSession(request, response);
  return response;
}

/**
 * Kayan oturum süresi (karar 0361): sayfa gezinmesinde geçerli oturumun `expires_at` değeri en fazla
 * günde bir ileri alınır ve çerez AYNI ana kadar yeniden yazılır. Server Component çerez yazamadığı
 * için burada. Yalnız GET: giriş ve çıkış (POST) kendi `Set-Cookie`'sini yazar. `/api/*` (yoklama,
 * arka plan) oturumu uzatmaz. Hata isteği bozmaz.
 */
async function slideSession(request: NextRequest, response: NextResponse): Promise<void> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token || request.method !== "GET" || request.nextUrl.pathname.startsWith("/api/")) return;
  try {
    const expiresAt = await renewSessionExpiry(getDatabase(), token);
    if (!expiresAt) return;
    response.cookies.set(
      SESSION_COOKIE,
      token,
      sessionCookieOptions(expiresAt.getTime() - Date.now()),
    );
  } catch {
    console.error("[oturum] sure yenilenemedi");
  }
}

async function route(request: NextRequest): Promise<NextResponse> {
  const { pathname, searchParams } = request.nextUrl;

  // 0. Yönetim ana makinesi. Yol yönlendirmesi kolaylıktır; server action'lar
  // her yola POST edilebildiği için asıl kural `dal.ts` yetenek kapısında da var.
  const policy = adminHostPolicy();
  const hostRoute = routeAdminHost(policy, {
    host: request.headers.get("host"),
    pathname,
    search: request.nextUrl.search,
    publicOrigin: publicOriginFor(policy),
  });
  if (hostRoute.action === "redirect") {
    // Mutlak adres, başlık doğrudan: `NextResponse.redirect` localhost'u isteğin
    // ana makinesine çevirir (yerelde döngü).
    return new NextResponse(null, {
      status: hostRoute.status,
      headers: { location: hostRoute.location },
    });
  }
  if (hostRoute.action === "not_found") {
    // API uçları makine okur: gövdesiz 404. Sayfa yolları insan görür: 404 belgesi (#717).
    if (pathname.startsWith("/api/")) return new NextResponse(null, { status: 404 });
    return new NextResponse(request.method === "HEAD" ? null : notFoundDocument(), {
      status: 404,
      headers: NOT_FOUND_HEADERS,
    });
  }

  // Yönetim alanı (P3, docs/decisions/0044):
  // - `/yonetim/giris` ayrı giriş ekranıdır; adres aynı kalır, sayfa yönetim
  //   layout'unun dışındaki `/giris/yonetim`'den çizilir (kapıya takılmaz).
  // - Oturumu olmayan → `/yonetim/giris` (dönüş yoluyla).
  // - Diğerleri: gerçek yol `x-arilla-path` ile sunucuya iletilir; istemcinin
  //   aynı adlı başlığı burada ezilir. Asıl yetki ve oturum kuralları her
  //   sayfada `requireCapability` ile uygulanır.
  if (pathname === ADMIN_LOGIN_PAGE_PATH) {
    const page = new URL(`${ADMIN_LOGIN_PAGE}${request.nextUrl.search}`, request.url);
    return NextResponse.rewrite(page);
  }
  if (isAdminPath(pathname)) {
    const target = `${pathname}${request.nextUrl.search}`;
    if (!request.cookies.has("session")) {
      return NextResponse.redirect(new URL(adminLoginPath(target), request.url));
    }
    const forwarded = new Headers(request.headers);
    forwarded.set(ADMIN_PATH_HEADER, target);
    return NextResponse.next({ request: { headers: forwarded } });
  }

  // Karar 0204: ana sayfada acilan sohbet/arama turu (`/?s=`, `/?q=`) bakim ilkesinde eski `/sohbet`
  // yuzeyi sayilir; parametresiz `/` degismez.
  const chatSurface = pathname === "/" && (searchParams.has("q") || searchParams.has("s"));
  // Karar 0345: mobil sohbet uclari da sohbet yuzeyidir.
  const mobileChat = pathname.startsWith("/api/mobile/v1/chats");
  const policyPath = chatSurface || mobileChat ? "/sohbet" : pathname;
  if (!bypassMaintenance(pathname)) {
    const status = await readSystemStatus();
    if (status && isBlocked(status, policyPath)) {
      // RSC and action responses must not be mistaken for an HTML payload.
      if (
        request.method !== "GET" ||
        pathname.startsWith("/api/") ||
        request.headers.get("rsc") === "1"
      ) {
        return NextResponse.json(
          { error: "maintenance", ...status },
          {
            status: 503,
            headers: { "cache-control": "no-store", "retry-after": "30" },
          },
        );
      }
      return new NextResponse(maintenanceDocument({ status, returnPath: pathname }), {
        status: 503,
        headers: MAINTENANCE_HEADERS,
      });
    }
  }

  // 0. Lansman öncesi ürün kapısı (P2): oturumu olmayan ziyaretçi public
  // ürün yollarından doğrudan landing'e gider (tarayıcılar temiz 307 alır).
  // Oturumu olanın rolü burada bilinmez; asıl denetim her sayfada
  // `requireProductAccess` ile yapılır.
  if (!isProductOpen() && !request.cookies.has("session") && isPublicProductPath(pathname)) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  if (pathname === "/" || pathname === "/sohbet") {
    const q = searchParams.get("q");
    if (q && isLinkSearchInput(q)) {
      return NextResponse.redirect(new URL(canonicalLinkSearchHref(q), request.url));
    }
  }
  // Kanonik olmayan link araması adresi (izleme parametresi, fragment) tek
  // adımda kanonik adrese: sayfa akış (loading.tsx) içinde yönlendirseydi
  // yanıt 200 olur, yönlendirme istemcide yapılırdı.
  if (pathname === LINK_SEARCH_PATH) {
    const raw = searchParams.get("url");
    const checked = raw ? checkLinkSearchUrl(raw) : null;
    if (raw && checked?.ok && raw !== checked.normalized.url) {
      return NextResponse.redirect(new URL(canonicalLinkSearchHref(raw), request.url));
    }
  }

  const needsSession = USER_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (needsSession && !request.cookies.has("session")) {
    // Girişten sonra aynı sayfaya dönülür; `next` yalnızca kendi yolumuzdur
    // ve her okumada `safeRedirectPath` ile yeniden süzülür.
    const loginPath = loginPathWithNext(`${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(new URL(loginPath, request.url));
  }

  // Eksik ya da kanonik UUID olmayan değer yenisiyle değiştirilir.
  if (
    (pathname.startsWith("/sohbet") || chatSurface) &&
    !validAnonymousSessionId(request.cookies.get(ANONYMOUS_SESSION_COOKIE)?.value)
  ) {
    const response = NextResponse.next();
    response.cookies.set(
      ANONYMOUS_SESSION_COOKIE,
      newAnonymousSessionId(),
      anonymousSessionCookieOptions(),
    );
    return response;
  }

  return NextResponse.next();
}

export const config = {
  // Dosyalar (`.png`, `.woff2`, `.xml` ...) ve `_next` dışındaki her yol: yönetim
  // ana makinesi ayrımı (görev 0) her sayfayı görmeli. Önceki dar listenin
  // yollarına bakan görevler aynen çalışır; diğer yollar `next()` ile geçer.
  matcher: ["/((?!_next/static|_next/image|.*\\.[a-zA-Z0-9]{2,5}$).*)"],
};
