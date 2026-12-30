import { notFound } from "next/navigation";
import { requireCapability } from "../../lib/dal.ts";

/**
 * Eşleşmeyen `/yonetim/*` yolları yönetim kabuğunun içinde 404 göstersin diye
 * (`../not-found.tsx`). Layout'un kapısı yeterli sayılmaz (karar 0082): yetkisiz
 * ziyaretçi 404 değil, diğer sayfalardaki gibi giriş/yetki yönlendirmesi alır.
 */
export default async function YonetimUnmatched() {
  await requireCapability("admin.access");
  notFound();
}
