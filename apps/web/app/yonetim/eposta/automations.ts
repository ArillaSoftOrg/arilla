import type { EmailSettings } from "@arilla/core";

/**
 * Otomatik e-postaların açıklaması. Yalnız gösterim: hiçbir şeyi tetiklemez ya da değiştirmez.
 * Bir tetikleyici ya da zamanlama değişirse burası da güncellenir (`automations.test.ts`
 * her şablonun listede olduğunu denetler).
 */
export interface Automation {
  id: string;
  group: "Hesap" | "Alarm" | "Form";
  title: string;
  /** `buildEmailPreviews` anahtarları. */
  templates: readonly string[];
  trigger: string;
  recipient: string;
  timing: string;
  /** Panel anahtarı; `always` kapatılamaz, `unused` bugün tetiklenmez. */
  control: keyof EmailSettings | "always" | "unused";
  note?: string;
}

export const AUTOMATIONS: readonly Automation[] = [
  {
    id: "verify",
    group: "Hesap",
    title: "Hesap doğrulama",
    templates: ["verify_email"],
    trigger: "E-postayla kayıt olunur ya da yeniden gönderim istenir",
    recipient: "Kayıt olan",
    timing: "Anında",
    control: "always",
  },
  {
    id: "exists",
    group: "Hesap",
    title: "Hesap zaten var",
    templates: ["account_exists"],
    trigger: "Kayıtlı adresle yeniden kayıt denenir",
    recipient: "Hesap sahibi (personel hariç)",
    timing: "Anında",
    control: "always",
  },
  {
    id: "welcome",
    group: "Hesap",
    title: "Hoş geldin",
    templates: ["welcome"],
    trigger: "Yeni hesap açılır",
    recipient: "E-postası olan yeni hesap",
    timing: "Anında",
    control: "always",
    note: "Gönderilemezse giriş yine tamamlanır.",
  },
  {
    id: "reset",
    group: "Hesap",
    title: "Şifre sıfırlama",
    templates: ["reset_password"],
    trigger: "Şifresi olan hesap “şifremi unuttum” der",
    recipient: "Hesap sahibi (personel hariç)",
    timing: "Anında",
    control: "always",
  },
  {
    id: "add",
    group: "Hesap",
    title: "Şifre ekleme",
    templates: ["add_password"],
    trigger: "Şifresi olmayan hesap “şifremi unuttum” der",
    recipient: "Hesap sahibi (personel hariç)",
    timing: "Anında",
    control: "always",
  },
  {
    id: "changed",
    group: "Hesap",
    title: "Şifre değişti",
    templates: ["password_changed"],
    trigger: "Şifre değiştirilir ya da sıfırlanır",
    recipient: "Hesap sahibi",
    timing: "Anında",
    control: "always",
    note: "Gönderilemezse işlem yine tamamlanır.",
  },
  {
    id: "login",
    group: "Hesap",
    title: "Giriş bağlantısı",
    templates: ["login_link"],
    trigger: "Giriş bağlantısı istenir",
    recipient: "İsteyen adres",
    timing: "Bugün tetiklenmiyor",
    control: "unused",
    note: "Gönderim kodu duruyor ama giriş ekranı bugün bunu çağırmıyor.",
  },
  {
    id: "price",
    group: "Alarm",
    title: "Fiyat alarmı",
    templates: ["price_drop_alert"],
    trigger: "Takip edilen ürünün fiyatı alarm koşulunu sağlar",
    recipient: "Alarmı kuran",
    timing: "15 dakikada bir denetlenir",
    control: "priceAlerts",
    note: "Bir kez gider, alarm kapanır. Başarısız gönderim yeniden denenmez.",
  },
  {
    id: "stock",
    group: "Alarm",
    title: "Stok ve beden alarmı",
    templates: ["size_restock_alert"],
    trigger: "Ürün ya da beden yeniden stoğa girer",
    recipient: "Alarmı kuran",
    timing: "15 dakikada bir denetlenir",
    control: "priceAlerts",
    note: "Bir kez gider, alarm kapanır. Fiyat alarmıyla aynı anahtara bağlıdır.",
  },
  {
    id: "team",
    group: "Form",
    title: "Ekibe form bildirimi",
    templates: ["contact_team", "feedback_team"],
    trigger: "Web’de iletişim ya da geri bildirim formu gönderilir",
    recipient: "Ekip adresi",
    timing: "Anında",
    control: "teamNotifications",
    note: "İletide gönderenin adresi ve mesaj metni yer almaz.",
  },
  {
    id: "visitor",
    group: "Form",
    title: "Ziyaretçi onayı",
    templates: ["contact_visitor", "feedback_visitor"],
    trigger: "Formda e-posta adresi bırakılır",
    recipient: "Formu gönderen",
    timing: "Anında",
    control: "visitorConfirmations",
  },
];
