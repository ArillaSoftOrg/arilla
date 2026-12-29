/**
 * Karar 0312 — Director hamle sözleşmesi (`moves[]`).
 *
 * Yorumlayıcı çağrısı artık TEK karar noktasıdır: niyet yaması + rehber + soru ile birlikte, bu turda
 * hangi hamlelerin birlikte yapıldığını tipli olarak bildirir. Ayrı bir "araştırma yönlendiricisi"
 * çağrısı yoktur (bayrak açıkken). Hamleler yeni bir motor değildir: `search/ask/inform/answer_shown/
 * compare` mevcut eylem ve alanların (action, question, guidance, answer, karşılaştırma yolu) tipli
 * kaydıdır; akışı yalnız `research` (araştırma koşusu kuyruğa alınır) ve `evaluate` (danışman
 * değerlendirmesi yazılır, karar 0348) değiştirir.
 *
 * Doğrulama YAPISALDIR (kelime listesi yok): model ne dediğinden bağımsız olarak, sunucunun bildiği
 * kapasite ve kanıtla çelişen hamle düşürülür. Anlamsal doğruluk garantisi değildir.
 */
type Env = Readonly<Record<string, string | undefined>>;

export const MOVE_KINDS = [
  "inform",
  "ask",
  "search",
  "compare",
  "answer_shown",
  "research",
  "evaluate",
  "none",
] as const;
export type MoveKind = (typeof MOVE_KINDS)[number];

export type ResearchMoveDepth = "light" | "full";

/**
 * Karar 0348: araştırmanın odağı. `alternatives`: referans ürünün benzerleri; `compare`: adı belli
 * modellerin karşılaştırması; `evidence`: inceleme, test ya da kullanıcı deneyimi.
 */
export const RESEARCH_FOCI = ["alternatives", "compare", "evidence"] as const;
export type ResearchFocus = (typeof RESEARCH_FOCI)[number];

export interface DirectorMove {
  move: MoveKind;
  /** Yalnız `research`: kapsam. */
  depth?: ResearchMoveDepth;
  /** Kısa teknik gerekçe (karar kaydı; kullanıcıya gösterilmez). */
  reason: string;
  /** Yalnız `research`: koşulları içeren, tek başına anlaşılır araştırma sorusu. */
  question?: string;
  /** Yalnız `research` (karar 0348): motorun ayrı plan çağrısı yapmadan başlaması için. */
  focus?: ResearchFocus;
  reference?: string;
  models?: string[];
  criteria?: string[];
  queries?: string[];
}

export const MOVES_MAX = 4;
export const MOVE_REASON_MAX = 120;
export const MOVE_QUESTION_MAX = 300;

export type MoveDrop =
  | "unknown_move"
  | "research_unavailable"
  | "research_after_ask"
  | "research_without_depth"
  | "answer_without_evidence"
  | "duplicate"
  | "none_with_others"
  | "too_many";

/** Bayrak: `CHAT_DIRECTOR=on` + `CHAT_DIRECTOR_USERS` listesi (`*` = herkes, karar 0328). */
export function isDirectorEnabled(userId: number, env: Env = process.env): boolean {
  if (env.CHAT_DIRECTOR?.trim() !== "on") return false;
  const list = (env.CHAT_DIRECTOR_USERS ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return list.includes("*") || list.includes(String(userId));
}

/** Modelin `moves` listesinde yazabildiği hamleler; `research` ve `evaluate` `goal`dan türetilir. */
const LISTED_MOVES = MOVE_KINDS.filter((kind) => kind !== "research" && kind !== "evaluate");

/**
 * Karar 0348: kullanıcının amacı TEK ve zorunlu seçimdir. İsteğe bağlı hamle listesinde model
 * araştırmayı bazen atlıyordu; amaç alanı atlanamaz ve hamle ondan türetilir.
 */
export const GOAL_KINDS = [
  "find",
  "similar",
  "compare",
  "evidence",
  "advice",
  "learn",
  "chat",
] as const;

/** Kök alanları `goal` ve `moves` olan şema genişletmesi (guidance/secondaryTerms ile aynı desen). */
export function withMoves<T extends object>(schema: T): T {
  const copy = structuredClone(schema) as {
    required?: string[];
    properties?: Record<string, unknown>;
  };
  if (copy.properties) {
    copy.required = [...(copy.required ?? []), "goal", "moves"];
    copy.properties.goal = {
      type: "object",
      additionalProperties: false,
      required: [
        "reason",
        "kind",
        "depth",
        "question",
        "reference",
        "models",
        "criteria",
        "queries",
      ],
      properties: {
        reason: { type: "string", maxLength: MOVE_REASON_MAX + 40 },
        kind: { type: "string", enum: [...GOAL_KINDS] },
        depth: { type: ["string", "null"], enum: ["light", "full", null] },
        question: { type: "string", maxLength: MOVE_QUESTION_MAX + 60 },
        reference: { type: "string", maxLength: 100 },
        models: { type: "array", maxItems: 4, items: { type: "string", maxLength: 80 } },
        criteria: { type: "array", maxItems: 3, items: { type: "string", maxLength: 60 } },
        queries: { type: "array", maxItems: 3, items: { type: "string", maxLength: 100 } },
      },
    };
    copy.properties.moves = {
      type: "array",
      maxItems: MOVES_MAX + 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["move", "reason"],
        properties: {
          move: { type: "string", enum: LISTED_MOVES },
          reason: { type: "string", maxLength: MOVE_REASON_MAX + 40 },
        },
      },
    };
  }
  return copy as T;
}

export const DIRECTOR_MOVES_INSTRUCTIONS = [
  "moves (çıktının kök alanı): bu turda yaptığın hamleler. Uyumlu birden fazla hamle seçebilirsin; hiçbiri zorunlu değildir. Hamleler action/question/guidance/answer alanlarınla TUTARLI olmalı: inform = guidance dolu; ask = action clarify ya da soru; search = action search; answer_shown = action answer (yalnız result_facts verildiyse); compare = gösterilen ya da adı geçen ürünleri karşılaştırıyorsun; none = bu turda yalnız sohbet.",
  "goal (çıktının kök alanı): kullanıcının bu mesajla NE ELDE ETMEK İSTEDİĞİ. TEK karar budur; sözcüklere değil amaca bak, aynı amaç çok farklı sözcüklerle söylenebilir. Önce reason'da amacı tek kısa cümleyle yaz, sonra kind seç:",
  "- similar: kullanıcının aklında belirli bir ürün ya da model var ama ONUN KENDİSİNİ değil, ona benzeyen, onun yerine geçen ya da aynı işi veya havayı veren BAŞKA ürünleri istiyor. O ürün reference olur.",
  "- compare: adı belli iki ya da daha çok modeli birbiriyle karşılaştırmak ya da aralarında karar vermek istiyor (gösterilen ürünler dahil).",
  "- evidence: açıkça inceleme, test sonucu, kullanıcı deneyimi ya da çıkan modeller gibi güncel dış bilgi istiyor.",
  "- advice: kendisi için seçim ya da öneri bekliyor: ne alması gerektiğini, hangisinin uyacağını soruyor ya da ihtiyacını, kullanım amacını anlatıp yol gösterilmesini istiyor (bütçe vermiş olabilir).",
  "- find: ürünleri görmek istiyor: yalnız ürün, model, marka ya da tür adı yazmış; fiyat, bütçe, renk, beden ya da özellikle daraltıyor; listedekilerden daha uygun fiyatlısını istiyor. Belirli bir modelin yalnız adını yazmak find'dır, similar değildir.",
  "- learn: bilgi istiyor: bir teknolojinin, malzemenin ya da kavramın ne olduğunu, iki teknolojinin farkını ya da gösterilen bir ürünün fiyatının nedenini soruyor. Bildiğini guidance ile anlat.",
  "- chat: selamlaşma, teşekkür, sohbet.",
  "similar, compare ve evidence haricî araştırma başlatır (research_available true ise); o turda soru sorma, message alanına tek kısa doğal cümle yaz ve şu alanları doldur. depth: light = tek ürün hakkında tek soru; full = diğerleri. question: koşulları, bütçeyi ve adı geçen ürünleri içeren, tek başına anlaşılır araştırma sorusu (en fazla 300 karakter; kişisel bilgi yazma). reference: similar için örnek ürünün tam adı (marka + model). models: compare ve evidence için araştırılacak modellerin tam adları (en fazla 4); kullanıcının ya da gösterilen listenin andığı adlar, uydurma. criteria: bu ürün türünde bu isteği belirleyen en fazla 3 kısa Türkçe ölçüt. queries: en fazla 3 arama sorgusu; en az biri İngilizce; similar için benzer modelleri ve başka markalardan alternatifleri aratır (yalnız ürün adı ve ölçüt; kişisel bilgi yok).",
  "Diğer amaçlarda depth null, question ve reference boş, models, criteria ve queries boş listedir. reason alanları en fazla 120 karakterdir; kullanıcı mesajını yineleme.",
].join("\n");

const GOAL_FOCUS: Partial<Record<string, ResearchFocus>> = {
  similar: "alternatives",
  compare: "compare",
  evidence: "evidence",
};

/** Amaçtan türeyen hamle; araştırma ya da değerlendirme gerektirmeyen amaçta yok. */
function goalMove(goal: unknown): Record<string, unknown>[] {
  if (!isRecord(goal) || typeof goal.kind !== "string") return [];
  if (goal.kind === "advice") return [{ move: "evaluate", reason: goal.reason }];
  const focus = GOAL_FOCUS[goal.kind];
  return focus ? [{ ...goal, move: "research", focus }] : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const texts = (value: unknown, count: number, length: number): string[] =>
  Array.isArray(value)
    ? value
        .filter((v): v is string => typeof v === "string" && v.trim() !== "")
        .map((v) => v.replace(/\s+/g, " ").trim().slice(0, length))
        .slice(0, count)
    : [];

/** Model çıktısının kökünden ham hamleler; biçim bozuksa boş. Asla fırlatmaz. */
export function parseMoves(raw: unknown): DirectorMove[] {
  if (!isRecord(raw)) return [];
  const listed: unknown[] = Array.isArray(raw.moves) ? raw.moves : [];
  const out: DirectorMove[] = [];
  for (const item of [...goalMove(raw.goal), ...listed].slice(0, MOVES_MAX + 1)) {
    if (!isRecord(item)) continue;
    const move = (MOVE_KINDS as readonly string[]).includes(item.move as string)
      ? (item.move as MoveKind)
      : null;
    // Bilinmeyen hamle atılır (sessizce uydurulmaz).
    if (move === null) continue;
    const focus = RESEARCH_FOCI.find((value) => value === item.focus);
    // Benzer ve karşılaştırma araştırması birden çok ürün demektir: kapsam odaktan bellidir.
    const depth =
      focus === "alternatives" || focus === "compare"
        ? "full"
        : item.depth === "light" || item.depth === "full"
          ? item.depth
          : focus
            ? "full"
            : undefined;
    const reason =
      typeof item.reason === "string" ? item.reason.trim().slice(0, MOVE_REASON_MAX) : "";
    const question =
      typeof item.question === "string" ? item.question.trim().slice(0, MOVE_QUESTION_MAX) : "";
    out.push({
      move,
      ...(depth ? { depth } : {}),
      reason,
      ...(question ? { question } : {}),
      ...(move === "research" && focus
        ? {
            focus,
            reference: texts([item.reference], 1, 100)[0] ?? "",
            models: texts(item.models, 4, 80),
            criteria: texts(item.criteria, 3, 60),
            queries: texts(item.queries, 3, 100),
          }
        : {}),
    });
  }
  return out;
}

export interface MoveContext {
  /** Sunucu araştırmaya izin veriyor mu (bayrak + izin listesi + yapılandırma). */
  researchAvailable: boolean;
  /** Modelin bu turdaki eylemi. */
  action: "clarify" | "search" | "answer" | "reply";
  /** Ekranda gösterilen (kayıtlı) ürün sayısı. */
  shownCount: number;
  /** `answer` eylemi için ürün gerçekleri verildi mi. */
  factsProvided: boolean;
}

export interface MoveVerdict {
  moves: DirectorMove[];
  dropped: MoveDrop[];
}

/**
 * Hamleleri sunucunun bildiğiyle sınar. Düşen hamle turu düşürmez; yalnız kendisi gider.
 * `research` yalnız araştırma kullanılabiliyorsa, derinlik varsa ve aynı turda soru sorulmuyorsa kalır.
 */
export function validateMoves(raw: readonly DirectorMove[], ctx: MoveContext): MoveVerdict {
  const dropped: MoveDrop[] = [];
  const kept: DirectorMove[] = [];
  const seen = new Set<MoveKind>();
  for (const move of raw) {
    if (kept.length >= MOVES_MAX) {
      dropped.push("too_many");
      continue;
    }
    if (seen.has(move.move)) {
      dropped.push("duplicate");
      continue;
    }
    if (move.move === "research") {
      if (!ctx.researchAvailable) {
        dropped.push("research_unavailable");
        continue;
      }
      if (ctx.action === "clarify") {
        dropped.push("research_after_ask");
        continue;
      }
      if (!move.depth) {
        dropped.push("research_without_depth");
        continue;
      }
    }
    if (move.move === "answer_shown" && !(ctx.factsProvided && ctx.action === "answer")) {
      dropped.push("answer_without_evidence");
      continue;
    }
    seen.add(move.move);
    kept.push(move.move === "research" ? move : { move: move.move, reason: move.reason });
  }
  // `none` başka hamleyle birlikte anlamsızdır.
  if (kept.length > 1 && kept.some((m) => m.move === "none")) {
    dropped.push("none_with_others");
    return { moves: kept.filter((m) => m.move !== "none"), dropped };
  }
  return { moves: kept, dropped };
}

export function researchMove(moves: readonly DirectorMove[]): DirectorMove | null {
  return moves.find((m) => m.move === "research") ?? null;
}

/** Karar 0348: danışman değerlendirmesi istendi mi. */
export function wantsEvaluation(moves: readonly DirectorMove[]): boolean {
  return moves.some((m) => m.move === "evaluate");
}
