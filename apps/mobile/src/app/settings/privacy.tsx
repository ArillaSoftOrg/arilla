import { router } from "expo-router";
import { Row, Section } from "../../ui/rows";
import { openWeb, SettingsPage } from "../../ui/settings";

const LINKS = [
  ["Gizlilik Politikası", "/gizlilik", "shield-outline"],
  ["Kullanım Koşulları", "/kosullar", "document-text-outline"],
  ["Gelir ortaklığı açıklaması", "/affiliate-aciklamasi", "pricetag-outline"],
  ["İletişim", "/iletisim", "mail-outline"],
] as const;

export default function PrivacyCenter() {
  return (
    <SettingsPage>
      <Section title="Denetim">
        <Row
          icon="options-outline"
          label="Veri ve izin yönetimi"
          onPress={() => router.push("/settings/permissions")}
        />
      </Section>
      <Section title="Belgeler">
        {LINKS.map(([label, path, icon]) => (
          <Row
            key={path}
            icon={icon}
            label={label}
            trailing="external"
            onPress={() => openWeb(path)}
          />
        ))}
      </Section>
    </SettingsPage>
  );
}
