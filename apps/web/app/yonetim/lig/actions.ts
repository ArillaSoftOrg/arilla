"use server";

import { awardMpFeedback, blockMpInvite, decideMpReport } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { revalidatePath } from "next/cache";
import { requireCapability } from "../../lib/dal.ts";

/** ManiPuan onaylari (karar 0382). Yetki ve denetim kaydi cekirdekte. */
export async function decideReportAction(form: FormData): Promise<void> {
  const { actor } = await requireCapability("league.manage");
  await decideMpReport(getDatabase(), actor, {
    reportId: Number(form.get("id")),
    approve: form.get("karar") === "onayla",
  });
  revalidatePath("/yonetim/lig");
}

export async function awardFeedbackAction(form: FormData): Promise<void> {
  const { actor } = await requireCapability("league.manage");
  await awardMpFeedback(getDatabase(), actor, {
    feedbackId: Number(form.get("id")),
    kind: form.get("tur"),
  });
  revalidatePath("/yonetim/lig");
}

export async function blockInviteAction(form: FormData): Promise<void> {
  const { actor } = await requireCapability("league.manage");
  await blockMpInvite(getDatabase(), actor, {
    referralId: Number(form.get("id")),
    status: form.get("durum") === "cancelled" ? "cancelled" : "review",
    reason: String(form.get("gerekce") ?? ""),
  });
  revalidatePath("/yonetim/lig");
}
