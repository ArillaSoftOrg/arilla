"use server";

import {
  reorderShowcaseMembers,
  type ShowcaseWriteResult,
  setShowcaseArchived,
  setShowcaseLimit,
  setShowcaseMember,
  setShowcasePublished,
  setShowcaseSchedule,
  TrendValidationError,
} from "@arilla/core";
import { type Database, getDatabase } from "@arilla/db";
import { revalidatePath } from "next/cache";
import { requireFreshCapability } from "../../../lib/dal.ts";
import type { TrendActionResult } from "../actions.ts";

/**
 * Tematik vitrin işlemleri (karar 0358). İnce istemci: yetki, doğrulama, kilit ve denetim core'da.
 * Başlık, açıklama, oluşturma ve vitrin sırası terim action'larıyla (`../actions.ts`) yapılır.
 */
type Actor = Awaited<ReturnType<typeof requireFreshCapability>>["actor"];

const FAILURES: Record<Exclude<ShowcaseWriteResult["status"], "updated" | "unchanged">, string> = {
  not_found: "Vitrin ya da koleksiyon bulunamadı.",
  conflict: "Vitrin bu arada değişti. Sayfayı yenileyip tekrar dene.",
  archived: "Vitrin arşivde; önce arşivden çıkar.",
  invalid_terms: "Tema gizli ya da geçersiz; gizli temaya koleksiyon eklenemez.",
};

async function run(
  write: (db: Database, actor: Actor) => Promise<ShowcaseWriteResult>,
): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) {
    return {
      ok: false,
      message: "Güvenlik için bu işlemden önce yeniden giriş yap (son girişin 1 saatten eski).",
      reauthHref,
    };
  }
  try {
    const result = await write(getDatabase(), actor);
    if (result.status === "unchanged") return { ok: true, changed: false };
    if (result.status !== "updated") return { ok: false, message: FAILURES[result.status] };
    revalidatePath("/yonetim/trendler", "layout");
    revalidatePath("/trendler", "layout");
    return { ok: true, changed: true };
  } catch (error) {
    if (error instanceof TrendValidationError) return { ok: false, message: error.message };
    throw error;
  }
}

export async function setShowcasePublishedAction(input: {
  termId: number;
  published: boolean;
  reason: string;
}): Promise<TrendActionResult> {
  return run((db, actor) => setShowcasePublished(db, actor, input));
}

export async function setShowcaseScheduleAction(input: {
  termId: number;
  expectedFirstDay: string | null;
  expectedLastDay: string | null;
  firstDay: string | null;
  lastDay: string | null;
  reason: string;
}): Promise<TrendActionResult> {
  return run((db, actor) => setShowcaseSchedule(db, actor, input));
}

export async function setShowcaseArchivedAction(input: {
  termId: number;
  archived: boolean;
  reason: string;
}): Promise<TrendActionResult> {
  return run((db, actor) => setShowcaseArchived(db, actor, input));
}

export async function setShowcaseMemberAction(input: {
  termId: number;
  trendId: number;
  member: boolean;
  reason: string;
}): Promise<TrendActionResult> {
  return run((db, actor) => setShowcaseMember(db, actor, input));
}

export async function reorderShowcaseMembersAction(input: {
  termId: number;
  orderedIds: number[];
  expectedIds: number[];
  reason: string;
}): Promise<TrendActionResult> {
  return run((db, actor) => reorderShowcaseMembers(db, actor, input));
}

export async function setShowcaseLimitAction(input: {
  limit: number;
  expected: number;
  reason: string;
}): Promise<TrendActionResult> {
  return run((db, actor) => setShowcaseLimit(db, actor, input));
}
