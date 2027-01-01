import {
  adultRefusal,
  type ClarificationInput,
  chatCapabilities,
  compileQuery,
  createPostgresSearchProvider,
  createSeedAliasSource,
  DEFAULT_CLARIFICATION_REGISTRY,
  encodeInput,
  findDomain,
  isNeedRoutingPublic,
  isRestrictedText,
  loadLexicon,
  type QueryObject,
  replayConversation,
  resolveQuery,
  searchWithFallback,
  stripConversationalSearchFillers,
} from "@arilla/core";
import type { Database } from "@arilla/db";

/**
 * Misafir aramasi (model cagrisi yok). Misafir ekrani ile giristen sonraki sohbet (karar 0343)
 * AYNI islevleri kullanir: ayni adimlar ayni sonuclari verir.
 */
export const GUEST_RESULT_LIMIT = 6;
export const GUEST_FOUND_TEXT = "İsteğine uygun seçenekleri buldum.";
export const GUEST_EMPTY_TEXT =
  "Bu tarifle birebir eşleşme bulamadım; birlikte biraz daha netleştirebiliriz.";

/**
 * Karar 0344: niyet yonlendirmesi genel yayindayken misafire de gercek yetenegi soylenir (model cagrisi yok,
 * yalniz katalog aramasi). Pilot surerken metin degismez.
 */
export function guestEmptyText(): string {
  if (!isNeedRoutingPublic() || chatCapabilities({ kind: "guest" }).includes("general_guidance")) {
    return GUEST_EMPTY_TEXT;
  }
  return "Bu tarifle eşleşen ürün bulamadım. Giriş yapmadan yalnızca katalogdaki ürünlerde arama yapabiliyorum; soru sormak ya da araştırma yaptırmak için giriş yapabilirsin.";
}

function answerLabel(questionId: string, optionId: string): string | null {
  for (const domain of DEFAULT_CLARIFICATION_REGISTRY.domains) {
    const option = domain.facets
      .find((facet) => facet.id === questionId)
      ?.options.find((candidate) => candidate.id === optionId);
    if (option) return option.label;
  }
  return null;
}

export function guestAnswerRows(steps: readonly ClarificationInput[]) {
  return steps.flatMap((step) => {
    if (step.type === "answer") {
      const label = answerLabel(step.questionId, step.optionId);
      return label ? [{ key: encodeInput(step), text: label }] : [];
    }
    if (step.type === "skip") return [{ key: encodeInput(step), text: "Fark etmez" }];
    if (step.type === "text") return [{ key: encodeInput(step), text: step.text }];
    return [];
  });
}

export async function resolveGuestSearch(
  db: Database,
  query: string,
  steps: readonly ClarificationInput[],
) {
  // Decision 0411: no catalogue query for a restricted request, on web and mobile guests alike.
  const said = [query, ...steps.flatMap((step) => (step.type === "text" ? [step.text] : []))];
  const restricted = said.find(isRestrictedText);
  const refusal = restricted === undefined ? null : adultRefusal(restricted);
  const lexicon = await loadLexicon(db);
  const { decision } = replayConversation([{ type: "text", text: query }, ...steps], {
    registry: DEFAULT_CLARIFICATION_REGISTRY,
    lexicon,
  });
  let parsed: QueryObject | null = null;
  if (refusal === null && decision.action === "search") {
    const domain = findDomain(DEFAULT_CLARIFICATION_REGISTRY, decision.state.domainId);
    if (domain) {
      parsed = compileQuery(decision.state, DEFAULT_CLARIFICATION_REGISTRY);
    } else {
      const catalogQuery = stripConversationalSearchFillers(query) || query;
      ({ parsed } = await resolveQuery(db, catalogQuery));
    }
  }
  return { decision, parsed, refusal };
}

export async function searchGuestItems(db: Database, parsed: QueryObject) {
  const result = await searchWithFallback(
    createPostgresSearchProvider(db),
    {
      parsed: { ...parsed, sort: "balanced" },
      sort: "balanced",
      page: 1,
      pageSize: GUEST_RESULT_LIMIT,
    },
    { aliases: createSeedAliasSource() },
  );
  return result.items.slice(0, GUEST_RESULT_LIMIT);
}
