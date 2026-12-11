/**
 * Sohbet paylasim baglantisi (karar 0256, migration 0138).
 *
 * Sahip bir sohbetini salt okunur, herkese acik bir baglantiyla paylasir. Baglanti yetkidir
 * (capability URL): 16 rastgele bayt, base64url. Paylasilan gorunum SAHIBIN gorunumunden
 * ARINDIRILIR: gorsel eki ve ozeti, oylar/yorumlar, link mesaji yukleri ve acik netlestirme
 * sorusu kalkar (CLAUDE.md 10; docs/kvkk.md). Bu modul model cagirmaz.
 */
import { randomBytes } from "node:crypto";
import { chatMessage, conversation, conversationShare, type Database } from "@arilla/db";
import { and, asc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import {
  type ChatMessageView,
  type ConversationView,
  isUuid,
  loadConversation,
  toView,
} from "./service.ts";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Executor = Database | Tx;

/** Kullanici basina 24 saatte olusturulabilecek en fazla baglanti (kotuye kullanim tavani). */
export const SHARE_CREATES_PER_DAY = 20;

const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;

export function isShareToken(value: string): boolean {
  return TOKEN_RE.test(value);
}

export function generateShareToken(): string {
  return randomBytes(16).toString("base64url");
}

export type SharedConversationView = Pick<ConversationView, "id" | "title" | "messages"> & {
  currentIntent: null;
  pendingQuestion: null;
  awaitingReply: false;
};

/**
 * Sahibin mesajlarindan paylasilabilir olanlari birakir. Saf fonksiyon (birim testli).
 * - Kullanici: gorsel eki (`attachmentId`) atilir; yalniz-gorsel mesaj metni bos oldugundan elenir.
 * - Asistan netlestirme: gorsel ozeti atilir, soru metni kalir.
 * - Asistan arama/uyari: oy, degerlendirme oyu, gorsel ozeti ve link yuku atilir.
 */
export function sanitizeMessagesForShare(messages: readonly ChatMessageView[]): ChatMessageView[] {
  const out: ChatMessageView[] = [];
  for (const message of messages) {
    if (message.role === "user") {
      if (message.content.trim() === "") continue;
      const { attachmentId: _attachment, ...rest } = message;
      out.push(rest);
      continue;
    }
    if (message.kind === "clarify") {
      const { imageSummary: _summary, ...rest } = message;
      out.push(rest);
      continue;
    }
    const {
      imageSummary: _summary,
      link: _link,
      explanationHelpful: _explanation,
      answerRefs: _refs,
      ...rest
    } = message;
    out.push({ ...rest, helpful: null });
  }
  return out;
}

export type CreateShareResult =
  | {
      status: "ok";
      token: string;
      created: boolean;
      /** Baglantida gorunen mesaj sayisi ve sohbetteki toplam; fark = paylasilmayan yeni mesaj. */
      sharedCount: number;
      totalCount: number;
    }
  | { status: "not_found" }
  | { status: "rate_limited" };

/** Sahibin aktif baglantisini doner; yoksa olusturur (idempotent). */
export async function createShareLink(
  db: Database,
  input: { userId: number; conversationId: string; now?: Date },
): Promise<CreateShareResult> {
  const owned = await loadConversation(db, input);
  if (!owned || owned.messages.length === 0) return { status: "not_found" };
  const totalCount = await countMessagesUpTo(db, input.conversationId, null);
  const latestSeq = await latestMessageSeq(db, input.conversationId);
  return db.transaction(async (tx) => {
    const [active] = await tx
      .select({ token: conversationShare.token, upToSeq: conversationShare.upToSeq })
      .from(conversationShare)
      .where(
        and(
          eq(conversationShare.conversationId, input.conversationId),
          isNull(conversationShare.revokedAt),
        ),
      );
    if (active) {
      const sharedCount = await countMessagesUpTo(tx, input.conversationId, active.upToSeq);
      return {
        status: "ok",
        token: active.token,
        created: false,
        sharedCount,
        totalCount,
      } as const;
    }
    const since = new Date((input.now ?? new Date()).getTime() - 24 * 60 * 60 * 1000);
    const [recent] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(conversationShare)
      .where(
        and(eq(conversationShare.userId, input.userId), gte(conversationShare.createdAt, since)),
      );
    if ((recent?.n ?? 0) >= SHARE_CREATES_PER_DAY) return { status: "rate_limited" } as const;
    const token = generateShareToken();
    // Eszamanli iki istek: kismi unique indeks ikincisini reddeder; o durumda mevcut satir okunur.
    const inserted = await tx
      .insert(conversationShare)
      .values({
        conversationId: input.conversationId,
        userId: input.userId,
        token,
        upToSeq: latestSeq,
      })
      .onConflictDoNothing()
      .returning({ token: conversationShare.token });
    if (inserted[0]) {
      return {
        status: "ok",
        token: inserted[0].token,
        created: true,
        sharedCount: totalCount,
        totalCount,
      } as const;
    }
    const [again] = await tx
      .select({ token: conversationShare.token, upToSeq: conversationShare.upToSeq })
      .from(conversationShare)
      .where(
        and(
          eq(conversationShare.conversationId, input.conversationId),
          isNull(conversationShare.revokedAt),
        ),
      );
    if (!again) return { status: "not_found" } as const;
    const sharedCount = await countMessagesUpTo(tx, input.conversationId, again.upToSeq);
    return { status: "ok", token: again.token, created: false, sharedCount, totalCount } as const;
  });
}

async function latestMessageSeq(db: Executor, conversationId: string): Promise<number> {
  const [row] = await db
    .select({ seq: sql<number>`coalesce(max(${chatMessage.seq}), 0)::int` })
    .from(chatMessage)
    .where(eq(chatMessage.conversationId, conversationId));
  return row?.seq ?? 0;
}

async function countMessagesUpTo(
  db: Executor,
  conversationId: string,
  upToSeq: number | null,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(chatMessage)
    .where(
      upToSeq === null
        ? eq(chatMessage.conversationId, conversationId)
        : and(eq(chatMessage.conversationId, conversationId), lte(chatMessage.seq, upToSeq)),
    );
  return row?.n ?? 0;
}

/**
 * Sahibin ACIK eylemi: yeni mesajlari da paylasima ekler (kapsami sohbetin su anki sonuna tasir).
 * Baglanti ve anahtar degismez. Aktif baglanti yoksa ya da sohbet sahibin degilse `updated: false`.
 */
export async function extendShareLink(
  db: Database,
  input: { userId: number; conversationId: string },
): Promise<{ updated: boolean }> {
  if (!isUuid(input.conversationId)) return { updated: false };
  const latestSeq = await latestMessageSeq(db, input.conversationId);
  const rows = await db
    .update(conversationShare)
    .set({ upToSeq: latestSeq })
    .where(
      and(
        eq(conversationShare.conversationId, input.conversationId),
        eq(conversationShare.userId, input.userId),
        isNull(conversationShare.revokedAt),
      ),
    )
    .returning({ id: conversationShare.id });
  return { updated: rows.length > 0 };
}

/** Sahibin aktif baglantisi (varsa); dugme "paylasimi kapat" secenegini gostermek icin. */
export async function getActiveShareToken(
  db: Executor,
  input: { userId: number; conversationId: string },
): Promise<string | null> {
  if (!isUuid(input.conversationId)) return null;
  const [row] = await db
    .select({ token: conversationShare.token })
    .from(conversationShare)
    .where(
      and(
        eq(conversationShare.conversationId, input.conversationId),
        eq(conversationShare.userId, input.userId),
        isNull(conversationShare.revokedAt),
      ),
    );
  return row?.token ?? null;
}

/** Sahibin baglantisini kapatir; baska birinin sohbeti icin hicbir sey yapmaz. */
export async function revokeShareLink(
  db: Executor,
  input: { userId: number; conversationId: string; now?: Date },
): Promise<{ revoked: boolean }> {
  if (!isUuid(input.conversationId)) return { revoked: false };
  const rows = await db
    .update(conversationShare)
    .set({ revokedAt: input.now ?? new Date() })
    .where(
      and(
        eq(conversationShare.conversationId, input.conversationId),
        eq(conversationShare.userId, input.userId),
        isNull(conversationShare.revokedAt),
      ),
    )
    .returning({ id: conversationShare.id });
  return { revoked: rows.length > 0 };
}

/**
 * Herkese acik okuma: gecersiz, iptal edilmis ya da silinmis (90 gun) baglanti icin `null`.
 * Sahip kimligi, e-posta ve oturum bilgisi donmez.
 */
export async function loadSharedConversation(
  db: Executor,
  token: string,
): Promise<SharedConversationView | null> {
  if (!isShareToken(token)) return null;
  const [share] = await db
    .select({
      conversationId: conversationShare.conversationId,
      upToSeq: conversationShare.upToSeq,
    })
    .from(conversationShare)
    .where(and(eq(conversationShare.token, token), isNull(conversationShare.revokedAt)));
  if (!share) return null;
  const [row] = await db
    .select({ id: conversation.id, title: conversation.title })
    .from(conversation)
    .where(eq(conversation.id, share.conversationId));
  if (!row) return null;
  const rows = await db
    .select()
    .from(chatMessage)
    .where(
      share.upToSeq === null
        ? eq(chatMessage.conversationId, row.id)
        : and(eq(chatMessage.conversationId, row.id), lte(chatMessage.seq, share.upToSeq)),
    )
    .orderBy(asc(chatMessage.seq));
  const messages = sanitizeMessagesForShare(rows.map((message) => toView(message)));
  if (messages.length === 0) return null;
  return {
    id: row.id,
    title: row.title,
    messages,
    currentIntent: null,
    pendingQuestion: null,
    awaitingReply: false,
  };
}
