import type { Metadata } from "next";
import styles from "./admin.module.css";
import { Notice, PageHeader } from "./admin-ui.tsx";

export const metadata: Metadata = {
  title: "Sayfa bulunamadı – Yönetim",
  robots: { index: false, follow: false },
};

/**
 * Yönetim alanının 404'ü (#717). Yönetim kabuğunun (yan menü) İÇİNDE çizilir:
 * `notFound()` çağıran sayfalar (`/yonetim/kullanicilar/<olmayan>`) ve eşleşmeyen
 * `/yonetim/*` yolları (`[...rest]`) public siteye atılmaz. Durum kodu 404 kalır.
 */
export default function YonetimNotFound() {
  return (
    <div className={styles.pageNarrow}>
      <PageHeader
        title="Sayfa bulunamadı"
        description="Aradığın yönetim sayfası yok ya da kaldırılmış olabilir."
      />
      <Notice tone="info" title="Kayıt ya da sayfa bulunamadı">
        Bağlantı eski olabilir. Menüden devam edebilir ya da genel bakışa dönebilirsin.
      </Notice>
      <div className={styles.row}>
        <a href="/yonetim">Genel bakışa dön</a>
      </div>
    </div>
  );
}
