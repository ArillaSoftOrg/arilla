"use server";

import { confirmSessionAction, revokeOtherSessions, revokeOwnSession } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { revalidatePath } from "next/cache";
import { requireUser } from "../../lib/dal.ts";
import { type SessionActionResult, sessionActionFailure } from "./result.ts";

/**
 * Karar 0370. Kullanıcı kimliği yalnızca doğrulanmış oturumdan gelir; istemciden gelen tek hedef
 * bilgisi opak `ref`'tir ve yalnız bu kullanıcının oturumlarında aranır.
 */
export async function revokeSessionAction(
  ref: string,
  password?: string,
): Promise<SessionActionResult> {
  const user = await requireUser();
  const db = getDatabase();
  try {
    await confirmSessionAction(db, user, password);
    const revoked = await revokeOwnSession(db, user, ref);
    revalidatePath("/hesap/oturumlar");
    return revoked ? { status: "revoked", count: 1 } : { status: "gone" };
  } catch (error) {
    return sessionActionFailure(error);
  }
}

export async function revokeOtherSessionsAction(password?: string): Promise<SessionActionResult> {
  const user = await requireUser();
  const db = getDatabase();
  try {
    await confirmSessionAction(db, user, password);
    const count = await revokeOtherSessions(db, user);
    revalidatePath("/hesap/oturumlar");
    return { status: "revoked", count };
  } catch (error) {
    return sessionActionFailure(error);
  }
}
