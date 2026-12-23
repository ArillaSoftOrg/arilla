/**
 * docs/copy.md `email.price_drop_subject` / `email.restock_subject`. Ayrı
 * bir `size_restock` konu anahtarı yok - genel "yeniden stokta" konusu
 * kullanılır, beden bilgisi yalnızca gövdede geçer.
 *
 * docs/kvkk.md: alarm e-postaları işlemsel ileti (İYS gerekmez), bu yüzden
 * `email.unsubscribe` metni buraya eklenmiyor - o metin ticari ileti olan
 * haftalık özet için.
 *
 * `productTitle` merchant feed'inden veya kullanıcı linkinden gelir: HTML
 * gövdesine giren her dinamik değer ortak yerleşimde (`renderEmail`)
 * `escapeHtml`'den geçer. Konu ve düz metin gövde HTML değildir, kaçırılmaz.
 */
import { readAppUrl } from "../config/app-url.ts";
import { toEmailDeliveryError } from "../email/delivery-error.ts";
import { EMAIL_BRAND, type RenderedMail, renderEmail } from "../email/layout.ts";
import { emailFrom, getSmtpTransport } from "../email/transport.ts";
import type { AlertKind } from "./types.ts";

export interface SendAlertEmailInput {
  email: string;
  kind: AlertKind;
  productTitle: string;
  productUrl: string;
  sizeNorm?: string | null;
}

/** Konu satırında ürün adı bu uzunlukta kesilir; gövdede tam ad görünür. */
const SUBJECT_TITLE_MAX = 60;
const ALERTS_PATH = "/alarmlar";

function shortTitle(title: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  return clean.length > SUBJECT_TITLE_MAX
    ? `${clean.slice(0, SUBJECT_TITLE_MAX - 1).trimEnd()}…`
    : clean;
}

/**
 * Alarmları yönetme bağlantısı (`/alarmlar`). Site adresi okunamazsa bağlantı verilmez;
 * e-posta yine gönderilir.
 */
export function alertsManageUrl(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  try {
    const base = readAppUrl(env);
    return base ? `${base}${ALERTS_PATH}` : null;
  } catch {
    return null;
  }
}

export function buildAlertEmail(
  input: Omit<SendAlertEmailInput, "email">,
  manageUrl: string | null = null,
): RenderedMail {
  const name = shortTitle(input.productTitle);
  const restock = input.kind === "restock" || input.kind === "size_restock";
  const size = input.kind === "size_restock" && input.sizeNorm ? input.sizeNorm : null;

  const details = [{ label: "Ürün", value: input.productTitle }];
  if (size) details.push({ label: "Beden", value: size });

  const footer = `${EMAIL_BRAND}'de bu ürün için alarm kurduğun için gönderildi. Bu ileti işlemseldir; reklam içermez.`;
  // Alarm tetiklenince tüketilir (trigger-alerts): bir kez haber verir, sonra kapanır.
  const closing = [
    manageUrl
      ? `Bu alarm bir kez haber verir ve şimdi tamamlandı. Diğer alarmlarını ${manageUrl} adresinden görebilirsin.`
      : "Bu alarm bir kez haber verir ve şimdi tamamlandı. Diğer alarmlarını hesabındaki Alarmlar sayfasından görebilirsin.",
  ];

  if (restock) {
    return renderEmail({
      subject: `${name} yeniden stokta`,
      preheader: size
        ? `Takip ettiğin ürünün ${size} bedeni yeniden stokta.`
        : "Takip ettiğin ürün yeniden stokta.",
      eyebrow: "Stok alarmı",
      title: size ? "Beklediğin beden yeniden stokta" : "Takip ettiğin ürün yeniden stokta",
      paragraphs: [
        size
          ? `Alarm kurduğun ürünün ${size} bedeni yeniden stoğa girdi. Stok hızla değişebilir; güncel durumu ürün sayfasında görebilirsin.`
          : "Alarm kurduğun ürün yeniden stoğa girdi. Stok hızla değişebilir; güncel durumu ürün sayfasında görebilirsin.",
      ],
      details,
      action: { label: "Ürünü gör", url: input.productUrl },
      closing,
      footer,
    });
  }

  return renderEmail({
    // docs/copy.md `email.price_drop_subject` ("ucuz" kelimesi arayüzde geçmez, glossary).
    subject: `${name} fiyatı düştü`,
    preheader: "Takip ettiğin ürünün fiyatı düştü. Güncel teklifleri karşılaştır.",
    eyebrow: "Fiyat alarmı",
    title: "Takip ettiğin ürünün fiyatı düştü",
    paragraphs: [
      "Alarm kurduğun ürünün fiyatı düştü. Fiyatlar mağazaya göre değişebilir; güncel teklifleri ürün sayfasında karşılaştırabilirsin.",
    ],
    details,
    action: { label: "Teklifleri karşılaştır", url: input.productUrl },
    closing,
    footer,
  });
}

export async function sendAlertEmail(input: SendAlertEmailInput): Promise<void> {
  const { email, ...content } = input;
  try {
    await getSmtpTransport().sendMail({
      from: emailFrom(),
      to: email,
      ...buildAlertEmail(content, alertsManageUrl()),
    });
  } catch (error) {
    throw toEmailDeliveryError(error);
  }
}
