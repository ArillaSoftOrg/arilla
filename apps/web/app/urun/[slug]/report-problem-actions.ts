"use server";

import { createMpReport, type ReportResult } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { verifySession } from "../../lib/dal.ts";

export async function reportProblemAction(kind: string, productId: number): Promise<ReportResult> {
  const user = await verifySession();
  if (!user) return "unavailable";
  try {
    return await createMpReport(getDatabase(), user.id, { kind, productId });
  } catch {
    return "unavailable";
  }
}
