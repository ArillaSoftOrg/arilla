/**
 * Karar 0355: sohbette urun linki de arastirilir. Link turu modelsizdir ve sayfa arka planda
 * okundugu icin arastirma, urun adi BELLI OLDUKTAN sonra sohbet okunurken bir kez kuyruga yazilir.
 * Ad sayfadan, sayfa okunamadiysa yapistirilan adresten gelir ve arastirmaya oldugu gibi gider.
 */

import type { Database } from "@arilla/db";
import { sql } from "drizzle-orm";
import { isResearchable } from "../research/engine.ts";
import { isRestrictedText } from "../safety/adult-content.ts";
import { isDirectorEnabled } from "./director/moves.ts";
import { productResearch, wantsAlternatives } from "./image-identity.ts";
import type { ChatLinkPayload } from "./link.ts";
import { getChatLinkView, loadChatLinkResults } from "./link-view.ts";
import { isChatResearchEnabled } from "./research.ts";

/** Eski bir sohbeti acmak harcama baslatmaz. */
const FRESH_MINUTES = 10;
const REFERENCE_MAX = 100;

/** Marka + baslik; uzun baslik sozcuk sinirinda kisalir. Baslik yoksa `null`. */
export function linkResearchSubject(title: string | null, brand: string | null): string | null {
  const name = title?.replace(/\s+/g, " ").trim();
  if (isRestrictedText(name)) return null;
  if (!name) return null;
  const maker = brand?.trim();
  const full =
    maker && !name.toLocaleLowerCase("tr-TR").includes(maker.toLocaleLowerCase("tr-TR"))
      ? `${maker} ${name}`
      : name;
  if (full.length <= REFERENCE_MAX) return full;
  const cut = full.slice(0, REFERENCE_MAX + 1);
  const space = cut.lastIndexOf(" ");
  return cut.slice(0, space > 0 ? space : REFERENCE_MAX);
}

/** Son link mesaji icin arastirma kuyruga yazilir; tekrar cagri ve tercih turu ikinci kosu acmaz. */
export async function ensureLinkResearch(
  db: Database,
  input: {
    userId: number;
    conversationId: string;
    messages: readonly { seq: number; role: string; kind: string; link?: ChatLinkPayload }[];
  },
  env: Record<string, string | undefined> = process.env,
): Promise<void> {
  if (!isChatResearchEnabled(input.userId, env) || !isDirectorEnabled(input.userId, env)) return;
  const links = input.messages.filter(
    (m) => m.role === "assistant" && m.kind === "notice" && m.link,
  );
  const latest = links.at(-1);
  const link = latest?.link;
  if (!latest || !link) return;
  if (
    link.requestId !== null &&
    links.slice(0, -1).some((m) => m.link?.requestId === link.requestId)
  )
    return;

  const open = await db.execute(sql`
    SELECT 1 FROM chat_message m
     WHERE m.conversation_id = ${input.conversationId}::uuid AND m.seq = ${latest.seq}
       AND m.created_at > now() - make_interval(mins => ${FRESH_MINUTES})
       AND NOT EXISTS (SELECT 1 FROM research_run r
                        WHERE r.conversation_id = m.conversation_id AND r.assistant_seq = m.seq)
  `);
  if (open.rows.length === 0) return;

  const view = await getChatLinkView(db, link);
  if (view.state === "pending") return;
  let title: string | null = null;
  let brand: string | null = null;
  if (view.state === "resolved") {
    title = view.linkState.source.title;
    brand = view.linkState.source.brand;
  } else {
    title = (await loadChatLinkResults(db, link, view))?.fromUrl?.title ?? null;
  }
  const subject = linkResearchSubject(title, brand);
  if (!subject) return;
  // Kullanicinin linkle birlikte yazdigi istek (adres cikarilir); "benzeri" demediyse urunun kendisi.
  const asked = await db.execute<{ content: string }>(sql`
    SELECT content FROM chat_message
     WHERE conversation_id = ${input.conversationId}::uuid AND seq = ${latest.seq - 1}
       AND role = 'user'
  `);
  const written = (asked.rows[0]?.content ?? "").replace(/https?:\/\/\S+/g, " ");
  const { question: text, ...focus } = productResearch(
    subject,
    wantsAlternatives(written) ? "benzer" : "",
  );
  const question = text.slice(0, 1000);
  if (!isResearchable(question)) return;

  const plan = JSON.stringify({ decided: { reason: "link", ...focus } });
  await db.execute(sql`
    INSERT INTO research_run
      (conversation_id, user_id, user_message_seq, assistant_seq, question, floor, plan)
    SELECT c.id, c.user_id, ${latest.seq - 1}, ${latest.seq}, ${question}, NULL, ${plan}::jsonb
      FROM conversation c
     WHERE c.id = ${input.conversationId}::uuid AND c.user_id = ${input.userId}
    ON CONFLICT (conversation_id, user_message_seq) DO NOTHING
  `);
}
