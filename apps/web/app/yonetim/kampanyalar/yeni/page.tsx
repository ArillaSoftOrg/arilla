import Link from "next/link";
import { requireCapability } from "../../../lib/dal.ts";
import styles from "../../admin.module.css";
import { PageHeader, Panel } from "../../admin-ui.tsx";
import { CampaignFormClient } from "../campaign-form-client.tsx";
import { CampaignSteps } from "../campaign-steps.tsx";
import layout from "../campaigns.module.css";

/** Yeni kampanya taslağı. Taslak oluşunca test, alıcılar ve gönderim kampanya sayfasındadır. */
export default async function NewCampaignPage() {
  await requireCapability("marketing.manage");

  return (
    <div className={styles.page}>
      <div className={layout.topLine}>
        <Link href="/yonetim/kampanyalar" className={layout.back}>
          ← E-posta kampanyaları
        </Link>
        <CampaignSteps current="İçerik" />
      </div>
      <PageHeader
        title="Yeni kampanya"
        description="Yalnız pazarlama e-postası iznini vermiş, doğrulanmış adresli hesaplara gider."
      />
      <div className={layout.two}>
        <Panel id="icerik" title="İçerik">
          <CampaignFormClient mode="create" />
        </Panel>
        <Panel id="onizleme" title="Önizleme">
          <p className={styles.muted}>
            Önizleme kaydedilen sürümden çizilir; taslak oluşturulunca görünür. Altbilgi ve
            abonelikten çıkma bağlantısı otomatik eklenir.
          </p>
        </Panel>
      </div>
    </div>
  );
}
