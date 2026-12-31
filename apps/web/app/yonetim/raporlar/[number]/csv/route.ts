import { AdminForbiddenError, getReportCsv } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { requireCapability } from "../../../../lib/dal.ts";

/** Saklanan rapor baytları (karar 0386). Yetki core'da da denetlenir; her indirme denetime yazılır. */
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ number: string }> },
): Promise<Response> {
  const { actor } = await requireCapability("reports.read");
  try {
    const file = await getReportCsv(getDatabase(), actor, (await params).number);
    if (!file) return new Response("Rapor bulunamadı.", { status: 404 });
    return new Response(file.body, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${file.name}"`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "x-content-sha256": file.sha256,
      },
    });
  } catch (error) {
    if (error instanceof AdminForbiddenError) return new Response("Yetki yok.", { status: 403 });
    throw error;
  }
}
