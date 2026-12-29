/** Verilen izinlerin görüldüğü ve geri çekildiği tek yer (karar 0350). */
import type { MobileSettings } from "@contract";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking } from "react-native";
import { api, errorText } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useConsent } from "../../lib/consent";
import { prefs } from "../../lib/prefs";
import { useLoad } from "../../lib/useLoad";
import { showDialog } from "../../ui/dialog";
import { Row, Section, SwitchRow } from "../../ui/rows";
import { ConsentSwitch, openWeb, SettingsPage } from "../../ui/settings";

export default function Permissions() {
  const { signedIn, me, config, refresh } = useAuth();
  const ensureConsent = useConsent();
  const full = signedIn && config?.settings === true;
  const { data, reload } = useLoad<MobileSettings>(full ? "me/settings" : null);
  const [ai, setAi] = useState(false);

  const readAi = useCallback(async () => setAi(await prefs.aiConsent()), []);
  useEffect(() => void readAi(), [readAi]);

  /** Açarken kullanım anındaki aynı bilgilendirme gösterilir; kapatmak anında geçerlidir. */
  async function change(photo: boolean, granted: boolean) {
    try {
      if (granted) await ensureConsent(photo);
      else if (photo) {
        await api("me/chat-image-consent", { method: "POST", body: { granted: false } });
        await refresh();
      } else await prefs.setAiConsent(false);
    } catch (error) {
      showDialog("Kaydedilemedi", errorText(error));
    } finally {
      await readAi();
    }
  }

  return (
    <SettingsPage>
      <Section title="Yapay zekâ">
        <SwitchRow
          icon="chatbubble-outline"
          label="Mesajların işlenmesi"
          hint="Mesajların yanıt için Google Gemini'ye gönderilir"
          value={ai}
          onChange={(granted) => void change(false, granted)}
        />
        {signedIn && (config?.image || me?.chatImageConsent) ? (
          <SwitchRow
            icon="image-outline"
            label="Fotoğrafların işlenmesi"
            hint="Eklediğin fotoğraf Google Gemini'ye gönderilir"
            value={me?.chatImageConsent === true}
            onChange={(granted) => void change(true, granted)}
          />
        ) : null}
      </Section>
      {data ? (
        <Section title="Hesap verileri">
          <ConsentSwitch
            kind="publicDiscovery"
            settings={data}
            reload={reload}
            icon="people-outline"
            label="Anonim keşif katkısı"
            hint="Bulduğun ürünler kimliğin görünmeden Keşfet'te yer alabilir"
          />
          <Row
            icon="sparkles-outline"
            label="Kişiselleştirme"
            value={data.consents.personalization ? "Açık" : "Kapalı"}
            onPress={() => router.push("/settings/personal")}
          />
          <Row
            icon="mail-outline"
            label="E-posta izni"
            value={data.consents.marketingEmail ? "Açık" : "Kapalı"}
            onPress={() => router.push("/settings/notifications")}
          />
          <Row
            icon="cloud-download-outline"
            label="Verilerini indir"
            trailing="external"
            onPress={() => openWeb("/hesap/veri-indir")}
          />
        </Section>
      ) : null}
      <Section title="Cihaz">
        <Row
          icon="phone-portrait-outline"
          label="Kamera ve mikrofon izinleri"
          trailing="external"
          onPress={() => void Linking.openSettings()}
        />
      </Section>
    </SettingsPage>
  );
}
