import { getConsents, hasChatImageConsent, isChatImageEnabled } from "@arilla/core";
import { getDatabase } from "@arilla/db";
import type { Metadata } from "next";
import { requireUser } from "../../lib/dal.ts";
import account from "../account.module.css";
import { Icon, IconTile, PageHeader, Section } from "../account-ui.tsx";
import { ChatImageConsentWithdraw } from "./chat-image-consent-client.tsx";
import { PrivacyTogglesClient } from "./privacy-toggles-client.tsx";

export const metadata: Metadata = {
  title: "Gizlilik tercihleri",
  robots: { index: false, follow: false },
};

/**
 * Rızanın geri çekilebildiği yer (karar 0060, docs/kvkk.md). Yeni hesaplarda
 * kişiselleştirme ve anonim keşif katkısı varsayılan açık başlar; `/hesap`
 * sade kalsın diye anahtarlar burada, ayrı bir sayfadadır. Pazarlama e-postası
 * izni de buradadır (karar 0333).
 */
export default async function GizlilikTercihleriPage() {
  const user = await requireUser();
  const consents = await getConsents(getDatabase(), user.id);
  // Karar 0101, 0105: geri cekme bayraktan bagimsiz (izin varsa her zaman gorunur); izin yokken
  // bolum yalniz ozellik aciksa gorunur, boylece kapali bir ozellik hakkinda bilgi gosterilmez.
  const chatImageGranted = await hasChatImageConsent(getDatabase(), user.id);

  return (
    <>
      <PageHeader
        title="Gizlilik tercihleri"
        lead="Kişiselleştirme ve anonim keşif yeni hesaplarda açık başlar. Tercihlerini istediğin zaman değiştirebilirsin; kapatınca ilgili kullanım durur."
      />
      <Section id="gizlilik-tercihler" title="Tercihler">
        <PrivacyTogglesClient
          historyAndPersonalization={consents.browsing_history || consents.personalization}
          publicDiscovery={consents.public_discovery}
          marketingEmail={consents.marketing_email}
          hasEmail={Boolean(user.email)}
        />
      </Section>
      {chatImageGranted || isChatImageEnabled() ? (
        <ChatImageConsentWithdraw granted={chatImageGranted} />
      ) : null}
      <Section id="veri-indir-baslik" title="Verilerin">
        <div className={account.panel}>
          {/* Düz `a`: indirme ucu sayfa değil; `Link` onu önceden getirmeye çalışırdı. */}
          <a href="/hesap/veri-indir" download className={account.row}>
            <IconTile name="download" />
            <span className={account.rowText}>
              <span className={account.rowTitle}>Verilerimi indir</span>
              <span className={account.rowMeta}>Hesabındaki veriler, JSON dosyası olarak.</span>
            </span>
            <Icon name="chevron" size={18} />
          </a>
        </div>
      </Section>
    </>
  );
}
