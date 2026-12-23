/**
 * Tur yonlendiricisi (karar 0233, plan F1). Saf: model cagrisindan ONCE, deterministik.
 *
 * Her mesajda tum hat calismaz: yapilandirilmis aksiyon ve gorunum degisimi modelsizdir;
 * yalniz serbest metin, urun sorusu ve (simdilik) netlestirme cevabi model ister.
 */
import type { ChatAction } from "./actions.ts";
import { looksLikeResultQuestion } from "./answer.ts";
import { extractChatLink } from "./link.ts";

export type TurnInput =
  | { kind: "action"; action: ChatAction }
  | { kind: "option" | "skip" }
  | { kind: "text"; text: string; hasImage: boolean };

export interface RouteContext {
  hasCurrentIntent: boolean;
  linkEnabled: boolean;
  answerEnabled: boolean;
}

export type TurnRouteName =
  | "structured_action"
  | "clarify_answer"
  | "view_change"
  | "product_question"
  | "free_text"
  | "link";

export interface RouteDecision {
  route: TurnRouteName;
  /** Bu tur model cagrisi gerektiriyor mu (0 / 1 cagri; karar 0074 tavani degismez). */
  needsModel: boolean;
  /** Bu tur yeni bir katalog aramasi gerektiriyor mu. */
  needsSearch: boolean;
}

export function classifyTurn(input: TurnInput, context: RouteContext): RouteDecision {
  switch (input.kind) {
    case "action": {
      const { kind } = input.action;
      if (kind === "show_all" || kind === "refresh_results") {
        return { route: "view_change", needsModel: false, needsSearch: kind === "refresh_results" };
      }
      if (kind === "compare" || kind === "similar_to") {
        return { route: "structured_action", needsModel: false, needsSearch: false };
      }
      return { route: "structured_action", needsModel: false, needsSearch: true };
    }
    case "option":
    case "skip":
      // Netlestirme secenekleri bugun modelin urettigi sorudan gelir; secenek yamasi
      // deterministik olana dek (plan F2) cevap modelden gecer.
      return { route: "clarify_answer", needsModel: true, needsSearch: true };
    case "text": {
      if (context.linkEnabled && !input.hasImage && extractChatLink(input.text).found) {
        return { route: "link", needsModel: false, needsSearch: false };
      }
      if (
        context.answerEnabled &&
        context.hasCurrentIntent &&
        looksLikeResultQuestion(input.text)
      ) {
        return { route: "product_question", needsModel: true, needsSearch: false };
      }
      return { route: "free_text", needsModel: true, needsSearch: true };
    }
  }
}
