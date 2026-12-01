/**
 * Ham token buraya parametre olarak girer ve yalnizca e-posta govdesindeki
 * baglantiya gomulur - hicbir yerde loglanmaz (decision 0006 madde 2).
 * Taşıyıcı `../email/transport.ts`'te paylaşılır (`account/send-alert-
 * email.ts` ile aynı bağlantı havuzu).
 *
 * Gönderim veya SMTP yapılandırma hatası `EmailDeliveryError` olarak
 * fırlatılır; çağıran "gönderdik" demeden önce bunu ele almak zorunda.
 */
import { toEmailDeliveryError } from "../email/delivery-error.ts";
import { EMAIL_BRAND, type RenderedMail, renderEmail } from "../email/layout.ts";
import { emailFrom, getSmtpTransport } from "../email/transport.ts";

export interface SendLoginEmailInput {
  email: string;
  loginUrl: string;
  /** Token'ın gerçek süresi (`AUTH_TOKEN_TTL_MINUTES`); metindeki süre bununla aynı olur. */
  ttlMinutes?: number;
}

const DEFAULT_TTL_MINUTES = 15;

export function buildLoginEmail(
  loginUrl: string,
  ttlMinutes: number = DEFAULT_TTL_MINUTES,
): RenderedMail {
  const minutes =
    Number.isFinite(ttlMinutes) && ttlMinutes > 0 ? Math.round(ttlMinutes) : DEFAULT_TTL_MINUTES;
  return renderEmail({
    // docs/copy.md `email.login_subject`
    subject: "Giriş bağlantın",
    preheader: `${EMAIL_BRAND}'ye giriş yapmak için bağlantın hazır. ${minutes} dakika geçerli.`,
    title: "Giriş bağlantın hazır",
    paragraphs: [
      `${EMAIL_BRAND}'ye giriş yapmak için aşağıdaki düğmeyi kullan.`,
      `Bağlantı ${minutes} dakika geçerli ve yalnızca bir kez kullanılabilir.`,
    ],
    action: { label: "Giriş yap", url: loginUrl },
    security: [
      "Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin; bağlantıya tıklamadıkça kimse hesabına giremez.",
    ],
  });
}

export async function sendLoginEmail(input: SendLoginEmailInput): Promise<void> {
  try {
    await getSmtpTransport().sendMail({
      from: emailFrom(),
      to: input.email,
      ...buildLoginEmail(input.loginUrl, input.ttlMinutes),
    });
  } catch (error) {
    throw toEmailDeliveryError(error);
  }
}
