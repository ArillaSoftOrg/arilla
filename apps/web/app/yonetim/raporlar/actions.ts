"use server";

import { generateReport, ReportRangeError } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCapability } from "../../lib/dal.ts";

export async function generateReportAction(formData: FormData): Promise<void> {
  const { actor } = await requireCapability("reports.generate");
  let target: string;
  try {
    const { number } = await generateReport(getDatabase(), actor, {
      from: formData.get("from"),
      to: formData.get("to"),
    });
    target = `/yonetim/raporlar/${number}`;
  } catch (error) {
    if (!(error instanceof ReportRangeError)) throw error;
    target = "/yonetim/raporlar?hata=donem";
  }
  revalidatePath("/yonetim/raporlar");
  redirect(target);
}
