/** Ayar ekranlarının okuma ve yazmaları (karar 0350). */
import {
  type ConsentKind,
  type ConsentState,
  clearHistory,
  deleteAlert,
  deleteAllConversations,
  getAccountFacts,
  getChatUsage,
  getConsents,
  listAlerts,
  listInterestCategories,
  type MobileConsentKind,
  type MobileSettings,
  type SessionUser,
  setAdultDeclaration,
  setConsent,
  setMobileAiConsent,
  submitFeedback,
  updateDisplayName,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { formatTRY } from "@arilla/ui";
import { clientIp } from "../../../../lib/client-ip.ts";
import { fail, json, notFound, readJson } from "./http.ts";

/** Web'deki `/hesap/gizlilik` anahtarlarıyla aynı eşleme: iki tür tek anahtarda yazılır. */
const CONSENTS: Record<
  Exclude<MobileConsentKind, "adultDeclaration" | "aiChat">,
  readonly ConsentKind[]
> = {
  personalization: ["browsing_history", "personalization"],
  publicDiscovery: ["public_discovery"],
  marketingEmail: ["marketing_email"],
};

export const isPersonalized = (consents: ConsentState) =>
  consents.browsing_history || consents.personalization;

type Alert = Awaited<ReturnType<typeof listAlerts>>[number];

function alertDetail(alert: Alert): string {
  if (alert.kind === "price_drop" && alert.targetPrice !== null) {
    return `${formatTRY(alert.targetPrice)} altına düşünce`;
  }
  if (alert.kind === "size_restock" && alert.sizeNorm) return `${alert.sizeNorm} bedeni gelince`;
  return alert.kind === "restock" ? "Stoğa girince" : "Fiyatı düşünce";
}

export async function readSettings(user: SessionUser): Promise<Response> {
  const db = getDatabase();
  const [consents, usage, alerts, facts] = await Promise.all([
    getConsents(db, user.id),
    getChatUsage(user.id).catch((error: unknown) => {
      console.error("[mobil] usage unavailable", error instanceof Error ? error.name : "unknown");
      return null;
    }),
    listAlerts(db, user.id),
    getAccountFacts(db, user.id),
  ]);
  if (!facts) return notFound();
  const personalization = isPersonalized(consents);
  const result: MobileSettings = {
    consents: {
      personalization,
      publicDiscovery: consents.public_discovery,
      marketingEmail: consents.marketing_email,
    },
    interests: personalization
      ? await listInterestCategories(db, user.id, { includeHistory: consents.browsing_history })
      : [],
    usage: usage?.map((row) => ({ ...row, resetsAt: row.resetsAt.toISOString() })) ?? null,
    alerts: alerts
      .filter((alert) => alert.isActive)
      .map((alert) => ({
        id: alert.alertId,
        slug: alert.slug,
        title: alert.title,
        detail: alertDetail(alert),
      })),
    account: { createdAt: facts.createdAt.toISOString(), methods: facts.methods },
  };
  return json(result);
}

export async function saveConsent(request: Request, user: SessionUser): Promise<Response> {
  const body = await readJson(request);
  // 18+ beyani riza degildir; web ile ayni kayda yazilir (karar 0403).
  if (body?.kind === "adultDeclaration") {
    if (typeof body.granted !== "boolean") return fail(400, "invalid_input");
    await setAdultDeclaration(getDatabase(), user.id, body.granted);
    return json({ status: "saved" });
  }
  if (body?.kind === "aiChat") {
    if (typeof body.granted !== "boolean") return fail(400, "invalid_input");
    await setMobileAiConsent(getDatabase(), user.id, body.granted);
    return json({ status: "saved" });
  }
  const kinds =
    typeof body?.kind === "string" && Object.hasOwn(CONSENTS, body.kind)
      ? CONSENTS[body.kind as keyof typeof CONSENTS]
      : undefined;
  const granted = body?.granted;
  if (!kinds || typeof granted !== "boolean") return fail(400, "invalid_input");
  // Adresi olmayan hesap yeni e-posta izni veremez; var olan izni kapatabilir (web ile aynı).
  if (granted && body?.kind === "marketingEmail" && !user.email) return fail(409, "no_email");
  const ip = clientIp(request.headers);
  await getDatabase().transaction(async (tx) => {
    for (const kind of kinds) {
      await setConsent(tx, { userId: user.id, kind, granted, ip, source: "account_settings" });
    }
  });
  return json({ status: "saved" });
}

export async function saveProfile(request: Request, user: SessionUser): Promise<Response> {
  const displayName = await updateDisplayName(
    getDatabase(),
    user.id,
    (await readJson(request))?.displayName,
  );
  return displayName ? json({ displayName }) : fail(400, "invalid_name");
}

export async function removeHistory(user: SessionUser): Promise<Response> {
  await clearHistory(getDatabase(), user.id);
  return json({ status: "deleted" });
}

export async function removeAlert(user: SessionUser, id: string): Promise<Response> {
  const { found } = await deleteAlert(getDatabase(), { userId: user.id, alertId: Number(id) });
  return found ? json({ status: "deleted" }) : notFound();
}

export async function removeAllChats(user: SessionUser): Promise<Response> {
  return json({ deleted: await deleteAllConversations(getDatabase(), user.id) });
}

/** "Sorun bildir": web'deki geri bildirim kaydıyla aynı tablo, aynı oran sınırı. */
export async function reportProblem(request: Request, user: SessionUser): Promise<Response> {
  const body = await readJson(request);
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (message.length < 10 || message.length > 2000) return fail(400, "invalid_input");
  const device = (request.headers.get("user-agent") ?? "").slice(0, 120);
  const result = await submitFeedback(getDatabase(), {
    fields: [
      ["category", "bug"],
      ["title", "Mobil uygulama sorun bildirimi"],
      ["message", `${message}\n\nUygulama: ${device}`],
      ["priority", "medium"],
    ],
    user,
    ip: clientIp(request.headers),
  });
  if (result.status === "ok") return json({ status: "ok" });
  if (result.status === "invalid") return fail(400, "invalid_input");
  return fail(result.status === "rate_limited" ? 429 : 503, result.status);
}
