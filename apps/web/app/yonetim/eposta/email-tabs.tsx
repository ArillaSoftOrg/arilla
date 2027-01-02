import { Tabs } from "../admin-ui.tsx";

export type EmailSection = "genel" | "kampanya" | "oto" | "sablon" | "gecmis" | "ayar";

const SECTIONS: readonly { id: EmailSection; label: string; href: string }[] = [
  { id: "genel", label: "Genel bakış", href: "/yonetim/eposta" },
  { id: "kampanya", label: "Kampanyalar", href: "/yonetim/kampanyalar" },
  { id: "oto", label: "Otomasyonlar", href: "/yonetim/eposta?s=oto" },
  { id: "sablon", label: "Şablonlar", href: "/yonetim/eposta?s=sablon" },
  { id: "gecmis", label: "Gönderim geçmişi", href: "/yonetim/eposta?s=gecmis" },
  { id: "ayar", label: "Ayarlar", href: "/yonetim/eposta?s=ayar" },
];

/** E-posta yönetiminin altı bölümü. Yetki her sayfada ayrıca istenir. */
export function EmailTabs({ active }: { active: EmailSection }) {
  return (
    <Tabs
      label="E-posta bölümleri"
      items={SECTIONS.map(({ id, label, href }) => ({ href, label, active: id === active }))}
    />
  );
}
