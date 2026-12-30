import { notFound } from "next/navigation";

/**
 * Eşleşmeyen `/yonetim/*` yolları yönetim kabuğunun içinde 404 göstersin diye
 * (`../not-found.tsx`). Yetki kapısı layout'tadır; gerçek sayfalar önce eşleşir.
 */
export default function YonetimUnmatched() {
  notFound();
}
