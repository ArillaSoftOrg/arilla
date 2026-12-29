/**
 * Karar 0312 — Director hamle sözleşmesi (`moves[]`).
 *
 * Yorumlayıcı çağrısı artık TEK karar noktasıdır: niyet yaması + rehber + soru ile birlikte, bu turda
 * hangi hamlelerin birlikte yapıldığını tipli olarak bildirir. Ayrı bir "araştırma yönlendiricisi"
 * çağrısı yoktur (bayrak açıkken). Hamleler yeni bir motor değildir: `search/ask/inform/answer_shown/
 * compare` mevcut eylem ve alanların (action, question, guidance, answer, karşılaştırma yolu) tipli
 * kaydıdır; yalnız `research` akışı değiştirir (araştırma koşusu kuyruğa alınır).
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
  "none",
] as const;
export type MoveKind = (typeof MOVE_KINDS)[number];

export type ResearchMoveDepth = "light" | "full";

export interface DirectorMove {
  move: MoveKind;
  /** Yalnız `research`: kapsam. */
  depth?: ResearchMoveDepth;
  /** Kısa teknik gerekçe (karar kaydı; kullanıcıya gösterilmez). */
  reason: string;
  /** Yalnız `research`: koşulları içeren, tek başına anlaşılır araştırma sorusu. */
  question?: string;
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

/** Kök alanı `moves` olan şema genişletmesi (guidance/secondaryTerms ile aynı desen). */
export function withMoves<T extends object>(schema: T): T {
  const copy = structuredClone(schema) as {
    required?: string[];
    properties?: Record<string, unknown>;
  };
  if (copy.properties) {
    copy.required = [...(copy.required ?? []), "moves"];
    copy.properties.moves = {
      type: "array",
      maxItems: MOVES_MAX + 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["move", "depth", "reason", "question"],
        properties: {
          move: { type: "string", enum: [...MOVE_KINDS] },
          depth: { type: ["string", "null"], enum: ["light", "full", null] },
          reason: { type: "string", maxLength: MOVE_REASON_MAX + 40 },
          question: { type: "string", maxLength: MOVE_QUESTION_MAX + 60 },
        },
      },
    };
  }
  return copy as T;
}

export const DIRECTOR_MOVES_INSTRUCTIONS = [
  "moves (çıktının kök alanı): bu turda yaptığın hamleler. Uyumlu birden fazla hamle seçebilirsin; hiçbiri zorunlu değildir. Hamleler action/question/guidance/answer alanlarınla TUTARLI olmalı: inform = guidance dolu; ask = action clarify ya da soru; search = action search; answer_shown = action answer (yalnız result_facts verildiyse); compare = gösterilen ya da adı geçen ürünleri karşılaştırıyorsun; research = haricî araştırma başlat; none = bu turda yalnız sohbet.",
  "TEK karar sensin: kataloğun (shown_products: başlık, fiyat, mağaza) ve sohbet hafızasının yettiği yerde haricî araştırma başlatma. Listeleme/filtreleme, bütçe ya da tercih güncelleme, daha ucuz/farklı alternatif, gösterilen ürünler hakkında soru, katalog bilgisiyle yapılabilen karşılaştırma, genel teknik bilgi sorusu ve selamlaşma araştırma DEĞİLDİR. Başlıktaki ya da satıcı açıklamasındaki bilgi bağımsız ölçüm değildir: bunu bağımsız doğrulanmış performans gibi sunma, koşullu ve açık dille söyle.",
  "research YALNIZ şu durumlarda (ve yalnız research_available true ise): kullanıcı haricî, güncel ya da bağımsız bilgi istiyor (inceleme, test sonucu, kullanıcı deneyimi, uzman görüşü); ya da soruyu cevaplamak için gereken kanıt katalogda ve sohbette yok ve genel bilgiyle de güvenle cevaplanamaz. depth: light = tek ürün hakkında tek soru; full = birden çok ürün ya da tavsiye için bağımsız kaynak. Aynı turda soru soruyorsan (ask) research ekleme: önce soruyu sor. research için message alanına kullanıcıya şimdi ne yapacağını söyleyen tek doğal cümle yaz.",
  "reason: kararın tek kısa teknik gerekçesi (en fazla 120 karakter; kullanıcı mesajını yineleme). depth ve question yalnız research için dolu (question: koşulları, bütçeyi ve adı geçen ürünleri içeren tek başına anlaşılır araştırma sorusu, en fazla 300 karakter; kişisel bilgi yazma), diğer hamlelerde depth null, question boş.",
].join("\n");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Model çıktısının kökünden ham hamleler; biçim bozuksa boş. Asla fırlatmaz. */
export function parseMoves(raw: unknown): DirectorMove[] {
  if (!isRecord(raw) || !Array.isArray(raw.moves)) return [];
  const out: DirectorMove[] = [];
  for (const item of raw.moves.slice(0, MOVES_MAX + 1)) {
    if (!isRecord(item)) continue;
    const move = (MOVE_KINDS as readonly string[]).includes(item.move as string)
      ? (item.move as MoveKind)
      : null;
    // Bilinmeyen hamle atılır (sessizce uydurulmaz).
    if (move === null) continue;
    const depth = item.depth === "light" || item.depth === "full" ? item.depth : undefined;
    const reason =
      typeof item.reason === "string" ? item.reason.trim().slice(0, MOVE_REASON_MAX) : "";
    const question =
      typeof item.question === "string" ? item.question.trim().slice(0, MOVE_QUESTION_MAX) : "";
    out.push({
      move,
      ...(depth ? { depth } : {}),
      reason,
      ...(question ? { question } : {}),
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
