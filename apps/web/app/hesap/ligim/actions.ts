"use server";

import { isLeagueEnabled, isMpVisible, markLeagueResultSeen, markMpSeen } from "@arilla/core";
import { getDatabase } from "@arilla/db";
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
