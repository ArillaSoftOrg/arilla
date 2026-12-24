/**
 * Harici (katalog dışı) canlı alışveriş çıkış kaydı (karar 0323; CLAUDE.md kural 8). `click` ve `offer` DEĞİŞMEZ;
 * sahte `offer_id` üretilmez. Yalnız INSERT. Saklanmaz: tam URL, başlık, arama metni, sağlayıcı belirteci,
 * API anahtarı, ham ürün verisi, sohbet kimliği. Alanlar hem burada hem veritabanı CHECK'lerinde doğrulanır.
 */
import { type Database, externalClick } from "@arilla/db";

export const EXTERNAL_CLICK_PROVIDERS = [
  "serpapi_google_shopping",
  "searchapi_google_shopping",
] as const;
export type ExternalClickProvider = (typeof EXTERNAL_CLICK_PROVIDERS)[number];

export interface ExternalClickInput {
  userId: number | null;
  sessionId: string;
  provider: string;
  liveRef: string;
  linkKind: "listed_store" | "alternative_store";
  /** Yalnız mağaza ana makine adı (küçük harf); URL değil. */
  sellerHost: string;
  /** Listedeki/çözümlenen fiyat, kuruş tamsayı; bilinmiyorsa `null`. */
  priceKurus: number | null;
}

export class ExternalClickInvalidError extends Error {
  constructor(field: string) {
    super(`external_click: gecersiz alan (${field})`);
    this.name = "ExternalClickInvalidError";
  }
}

const HOST_RE = /^[a-z0-9.-]{4,253}$/;
const REF_RE = /^lr_[0-9a-f]{20}$/;

export async function recordExternalClick(
  db: Database,
  input: ExternalClickInput,
): Promise<{ id: string }> {
  if (!(EXTERNAL_CLICK_PROVIDERS as readonly string[]).includes(input.provider)) {
    throw new ExternalClickInvalidError("provider");
  }
  if (!REF_RE.test(input.liveRef)) throw new ExternalClickInvalidError("liveRef");
  if (!HOST_RE.test(input.sellerHost)) throw new ExternalClickInvalidError("sellerHost");
  if (input.sessionId.length < 8 || input.sessionId.length > 100) {
    throw new ExternalClickInvalidError("sessionId");
  }
  if (
    input.priceKurus !== null &&
    (!Number.isSafeInteger(input.priceKurus) || input.priceKurus < 0)
  ) {
    throw new ExternalClickInvalidError("priceKurus");
  }
  const [row] = await db
    .insert(externalClick)
    .values({
      userId: input.userId,
      sessionId: input.sessionId,
      provider: input.provider as ExternalClickProvider,
      liveRef: input.liveRef,
      linkKind: input.linkKind,
      sellerHost: input.sellerHost,
      priceAtClick: input.priceKurus,
      surface: "chat_live",
    })
    .returning({ id: externalClick.id });
  if (!row) throw new Error("external_click: kayit yazilamadi");
  return { id: row.id };
}
