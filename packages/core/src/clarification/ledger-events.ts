/**
 * Konusma mesajlarindan tercih defteri olaylari (karar 0283). Saf; `ChatMessageView` ile yapisal
 * olarak uyumludur, boylece bu modul sohbet servisine bagimli degildir.
 *
 * Konu siniri: asistanin kayitli `relation` bilgisi varsa o kullanilir; yoksa (eski kayitlar) iki
 * ardisik arama niyetinin sorgu sozcukleri (ilk 5 harf) hic ortusmuyorsa yeni konu sayilir.
 */
import type { LedgerEvent } from "./ledger.ts";

export type LedgerMessage =
  | {
      role: "user";
      kind: "text" | "option" | "skip";
      content: string;
      /** `option` icin secilen degerin kimligi. */
      value?: string | null;
    }
  | {
      role: "assistant";
      kind: "clarify";
      question: {
        id: string;
        facet?: string | null;
        options?: readonly { value: string; label?: string; any?: boolean }[];
      } | null;
    }
  | {
      role: "assistant";
      kind: "search" | "notice";
      intent?: { query: string } | null;
      /** Karar 0308: aramayla birlikte sorulan soru (engellemeyen). */
      question?: {
        id: string;
        facet?: string | null;
        options?: readonly { value: string; label?: string; any?: boolean }[];
      } | null;
      relation?: "refine" | "new_independent" | "new_related" | null;
    };

const stems = (query: string): Set<string> =>
  new Set(
    query
      .toLocaleLowerCase("tr-TR")
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length >= 3)
      .map((word) => word.slice(0, 5)),
  );

/** Iki sorgu hic ortusmuyorsa (ve ikisi de doluysa) farkli konudur. */
export function queriesDisjoint(previous: string, next: string): boolean {
  const a = stems(previous);
  const b = stems(next);
  if (a.size === 0 || b.size === 0) return false;
  for (const stem of a) if (b.has(stem)) return false;
  return true;
}

export function ledgerEventsFromMessages(messages: readonly LedgerMessage[]): LedgerEvent[] {
  const events: LedgerEvent[] = [];
  let lastQuery: string | null = null;
  let pendingOptions: readonly { value: string; any?: boolean }[] = [];
  for (const message of messages) {
    if (message.role === "user") {
      if (message.kind === "skip") events.push({ type: "answer", kind: "skip", text: "" });
      else {
        const delegate =
          message.kind === "option" &&
          pendingOptions.some((option) => option.any === true && option.value === message.value);
        events.push({
          type: "answer",
          kind: message.kind,
          text: message.content,
          ...(delegate ? { delegate: true } : {}),
        });
      }
      pendingOptions = [];
      continue;
    }
    if (message.kind === "clarify") {
      pendingOptions = message.question?.options ?? [];
      events.push({
        type: "asked",
        facet: message.question?.facet ?? message.question?.id ?? null,
        options: (message.question?.options ?? []).map((option) => option.label ?? option.value),
      });
      continue;
    }
    const query = message.intent?.query ?? null;
    const reset =
      message.relation === "new_independent" ||
      (message.relation == null &&
        query !== null &&
        lastQuery !== null &&
        queriesDisjoint(lastQuery, query));
    if (reset) events.push({ type: "topic_reset" });
    if (query !== null) lastQuery = query;
    if (message.question) {
      pendingOptions = message.question.options ?? [];
      events.push({
        type: "asked",
        facet: message.question.facet ?? message.question.id ?? null,
        options: (message.question.options ?? []).map((option) => option.label ?? option.value),
      });
    }
  }
  return events;
}
