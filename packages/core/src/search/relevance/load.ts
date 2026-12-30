/** `Requirement`in veritabani tarafi (karar 0370): tur bilgisi surec ici onbellekten okunur; model yok. */
import type { Database } from "@arilla/db";
import { queryTypeFit } from "../type-fit-profile.ts";
import type { SearchConstraints } from "../types.ts";
import { buildRequirement, type Requirement } from "./relevance.ts";

export async function requirementFor(
  db: Database,
  constraints: SearchConstraints,
): Promise<Requirement> {
  const type = await queryTypeFit(db, {
    text: constraints.text,
    unparsed: constraints.unparsed ?? "",
    text_slots: constraints.text_slots,
  });
  return buildRequirement(constraints, type);
}
