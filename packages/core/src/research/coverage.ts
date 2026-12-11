/**
 * Araştırma kapsamı denetimi (karar 0277): istenen marka, ürün ve ölçütler kanıtla karşılandı mı.
 * Neyin önemli eksik olduğuna ve nasıl aranacağına model karar verir; marka ya da ürün başına sabit
 * sayı yoktur. Karşılanamayan konu raporda açıkça söylenir.
 */
import type { LlmJsonRequest } from "../llm/client.ts";
import { describeConstraints, safeQueries } from "./director.ts";
import type { Claim, ResearchConstraints } from "./types.ts";
import { attributeKey } from "./units.ts";

export const COVERAGE_SYSTEM = `Bir alışveriş araştırmasının kapsamını denetliyorsun. Soru, koşullar, incelenen ürünler,
ölçütler ve ürün başına eldeki bilgi adları verilir.
- gaps: tavsiyeyi etkileyecek ÖNEMLİ eksikler (istenen marka, ürün ya da ölçüt için bilgi yok ya da
  ürünler karşılaştırılamıyor). Her biri için eksiği hedefleyen tek kısa arama sorgusu yaz.
  Kanıt yeterliyse boş liste ver; küçük eksik için arama isteme. Sorguya kişisel bilgi yazma.`;

const COVERAGE_SCHEMA = {
  type: "object",
  properties: {
    gaps: {
      type: "array",
      items: {
        type: "object",
        properties: { about: { type: "string" }, query: { type: "string" } },
        required: ["about", "query"],
      },
    },
  },
  required: ["gaps"],
} as const;

const words = (value: string): string[] =>
  value
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("ı", "i")
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/** İstenen markalardan adı verilen ürünlerin hiçbirinde geçmeyenler. */
export function brandsWithout(brands: readonly string[], products: readonly string[]): string[] {
  const names = products.map((p) => new Set(words(p)));
  return brands.filter((brand) => {
    const own = words(brand);
    return own.length > 0 && !names.some((name) => own.every((w) => name.has(w)));
  });
}

export interface CoverageInput {
  question: string;
  constraints: ResearchConstraints;
  entities: readonly string[];
  criteria: readonly string[];
  claims: readonly Claim[];
}

/** Modelin seçtiği eksikler için süzgeçten geçmiş arama sorguları. */
export async function coverageQueries(
  input: CoverageInput,
  ask: (request: LlmJsonRequest) => Promise<Record<string, unknown>>,
): Promise<string[]> {
  const { question, constraints, entities, criteria, claims } = input;
  const held = entities.map((entity) => {
    const known = new Set(
      claims.filter((c) => c.entity === entity).map((c) => attributeKey(c.attribute)),
    );
    return `- ${entity}: ${[...known].join(", ") || "bilgi yok"}`;
  });
  const raw = await ask({
    systemInstruction: COVERAGE_SYSTEM,
    input: [
      `Soru: ${question}`,
      `Koşullar: ${describeConstraints(constraints) || "yok"}`,
      `Ölçütler: ${criteria.join("; ")}`,
      `Eldeki bilgiler:\n${held.join("\n")}`,
    ].join("\n"),
    schema: COVERAGE_SCHEMA,
    maxOutputTokens: 800,
  });
  const gaps = (Array.isArray(raw.gaps) ? raw.gaps : []) as { query?: unknown }[];
  return safeQueries(gaps.flatMap((g) => (typeof g?.query === "string" ? [g.query] : [])));
}

/** Kanıt bulunamayan marka, ürün ve ölçütler: rapor bunları susarak geçmez. */
export function uncoveredNotes(input: Omit<CoverageInput, "question">): string[] {
  const { constraints, entities, criteria, claims } = input;
  const backed = entities.filter((e) => claims.some((c) => c.entity === e));
  const notes = [
    ...brandsWithout(constraints.brands, backed).map(
      (brand) => `${brand} için doğrulanabilir ürün bilgisi bulunamadı.`,
    ),
    ...entities
      .filter((e) => !backed.includes(e))
      .map((e) => `${e} için doğrulanabilir bilgi bulunamadı.`),
  ];
  // Takip sorusunda eski kanıtın ölçüt numarası yoktur: ölçüt boşluğu söylenmez.
  if (claims.some((c) => c.criterion !== undefined)) {
    notes.push(
      ...criteria
        .filter((_, i) => !claims.some((c) => c.criterion === i))
        .map((criterion) => `"${criterion}" için kaynaklarda kanıt bulunamadı.`),
    );
  }
  return notes.slice(0, 5);
}
