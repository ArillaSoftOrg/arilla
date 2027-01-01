"use server";

import {
  isLeagueEnabled,
  isMpVisible,
  markLeagueResultSeen,
  markMpSeen,
  setAdultDeclaration,
  syncMp,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { revalidatePath } from "next/cache";
import { verifySession } from "../../lib/dal.ts";

export async function markLeagueResultSeenAction(weekStart: string): Promise<void> {
  const user = await verifySession();
  if (!user || !isLeagueEnabled(user.id)) return;
  if (typeof weekStart !== "string") return;
  await markLeagueResultSeen(getDatabase(), user.id, weekStart);
}

export async function markMpSeenAction(lastId: number): Promise<void> {
  const user = await verifySession();
  if (!user || !isMpVisible(user.id)) return;
  await markMpSeen(getDatabase(), user.id, lastId);
}

/** 18+ beyani (karar 0403). Onay kutusu isaretsiz gonderilirse hicbir sey yazilmaz. */
export async function declareAdultAction(form: FormData): Promise<void> {
  const user = await verifySession();
  if (!user || !isMpVisible(user.id) || form.get("adult") !== "on") return;
  await setAdultDeclaration(getDatabase(), user.id, true);
  await syncMp(getDatabase(), user.id, { force: true }).catch(() => {});
  revalidatePath("/hesap", "layout");
}

export async function withdrawAdultAction(): Promise<void> {
  const user = await verifySession();
  if (!user || !isMpVisible(user.id)) return;
  await setAdultDeclaration(getDatabase(), user.id, false);
  revalidatePath("/hesap", "layout");
}
