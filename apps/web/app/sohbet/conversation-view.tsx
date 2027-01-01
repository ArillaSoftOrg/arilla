import {
  ensureLinkResearch,
  ensureTurn,
  hasChatImageConsent,
  isChatAnswerEnabled,
  isChatAnswerProductRefsEnabled,
  isChatDiscoveryEnabled,
  isChatResearchEnabled,
  isChatTurnV3Enabled,
  isChatUxV2Enabled,
  loadAnswerProductCards,
  loadConversation,
  loadResearchRuns,
  resolveFeatures,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { notFound } from "next/navigation";
import { isUnstartedGuestChat } from "../lib/chat-start-flag.ts";
import { ChatInteractive } from "./chat-client.tsx";
import { ChatThread } from "./chat-thread.tsx";

/**
 * Kullanıcının kendi konuşması (karar 0074, 0204): ana sayfada `/?s=<conversationId>` olarak
 * çizilir (eski `/sohbet/[id]` sayfasının gövdesi; iş mantığı çoğaltılmadı). Sahiplik sorguda
 * (`user_id`) denetlenir; başkasının ya da olmayan sohbet 404'tür (varlığı sızdırılmaz).
 * Özellik kapalıysa yine 404. Çağıran, giriş yapmış ve ürüne erişebilen kullanıcıyı verir.
 */
export async function ConversationView({
  userId,
  conversationId,
  sirala,
}: {
  userId: number;
  conversationId: string;
  sirala?: string | undefined;
  /** Eski bağlantılarda kalan `?ac=`; kullanılmaz (karar 0252: bütün bloklar açık). */
  ac?: string | undefined;
}) {
  if (!isChatDiscoveryEnabled()) notFound();

  const view = await loadConversation(getDatabase(), { userId, conversationId });
  if (!view) notFound();

  const last = view.messages.at(-1);
  // Yalnızca son mesaj açık soruysa etkileşimli kart gösterilir. Karar 0308: aramayla birlikte
  // sorulan (engellemeyen) soru da son arama mesajında bekler.
  const question =
    last?.role === "assistant" &&
    (last.kind === "clarify" || (last.kind === "search" && last.question))
      ? view.pendingQuestion
      : null;
  const lastUser = [...view.messages].reverse().find((m) => m.role === "user" && m.kind === "text");

  // Karar 0233: güncel aramanın turu (son asistan arama mesajından önceki kullanıcı mesajı).
  const latestSearch = [...view.messages]
    .reverse()
    .find((m) => m.role === "assistant" && m.kind === "search");
  const actionTarget =
    isChatTurnV3Enabled() && latestSearch && !view.awaitingReply
      ? {
          conversationId: view.id,
          turnId: (await ensureTurn(getDatabase(), view.id, latestSearch.seq - 1)).id,
          stateVersion: latestSearch.seq - 1,
        }
      : null;

  // Karar 0270: bütün cevap kartları TEK sorguda ve beklenmeden okunur (ürün sonuçları gecikmez).
  const answers = isChatAnswerProductRefsEnabled()
    ? view.messages.flatMap((m) =>
        m.role === "assistant" && m.kind === "notice" && m.answerRefs
          ? [{ seq: m.seq, references: m.answerRefs }]
          : [],
      )
    : [];
  const answerCards =
    answers.length > 0
      ? loadAnswerProductCards(getDatabase(), { userId, conversationId: view.id, answers }).catch(
          (error: unknown) => {
            console.error(
              "[sohbet] answer cards unavailable",
              error instanceof Error ? error.name : "unknown",
            );
            return new Map<never, never>();
          },
        )
      : null;

  // Karar 0273: bayrak kapalıyken ek sorgu yok.
  const researchOn = isChatResearchEnabled(userId);
  // Karar 0355: link sayfası okunduysa (ya da adresten ad çıktıysa) araştırma bir kez kuyruklanır.
  if (researchOn) {
    await ensureLinkResearch(getDatabase(), {
      userId,
      conversationId: view.id,
      messages: view.messages,
    }).catch(() => console.error("[sohbet] link research queue failed"));
  }
  const research = researchOn
    ? await loadResearchRuns(getDatabase(), { userId, conversationId: view.id }).catch(() => [])
    : [];

  // Karar 0390: görünür özellikler mobil `config` ile aynı kayıttan.
  const features = resolveFeatures({ userId, platform: "web" });
  const imageEnabled = features.image;
  const imageConsent = imageEnabled && (await hasChatImageConsent(getDatabase(), userId));

  return (
    <ChatInteractive
      conversationId={view.id}
      awaitingReply={view.awaitingReply}
      imageEnabled={imageEnabled}
      imageConsent={imageConsent}
      question={question}
      questionMessage={question ? (last?.content ?? "") : ""}
      lastUserText={lastUser?.content ?? view.title}
      lastSeq={last?.seq ?? 0}
      guestStart={isUnstartedGuestChat(view.messages)}
      streamEnabled={features.sse}
      timelineEnabled={features.researchTimeline}
      progressEnabled={features.progress}
    >
      <ChatThread
        messages={view.messages}
        conversationId={view.id}
        sortParam={sirala}
        uxV2={isChatUxV2Enabled()}
        answerEnabled={isChatAnswerEnabled(userId)}
        actionTarget={actionTarget}
        answerCards={answerCards}
        timelineEnabled={features.researchTimeline}
        research={research}
      />
    </ChatInteractive>
  );
}
