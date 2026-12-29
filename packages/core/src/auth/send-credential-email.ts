/**
 * E-posta/sifre akisinin e-postalari (karar 0150, 0151): dogrulama, hos geldin,
 * sifre sifirlama, sifre degisikligi bildirimi, hesaba sifre ekleme ve "bu
 * adresle hesap var". Sablonlar `email/transactional-templates.ts`'te; baglanti
 * yalnizca govdeye gomulur, loglanmaz. Gonderim hatasi `EmailDeliveryError`
 * olarak firlar. Tasiyici `../email/transport.ts` (giris baglantisiyla ayni
 * SMTP havuzu); gonderen `EMAIL_FROM`, yanit adresi `EMAIL_REPLY_TO`.
 */
import { requireAppUrl } from "../config/app-url.ts";
import { toEmailDeliveryError } from "../email/delivery-error.ts";
import {
  buildTransactionalEmail,
  type TransactionalEmailKind,
} from "../email/transactional-templates.ts";
import { emailFrom, emailReplyTo, getSmtpTransport } from "../email/transport.ts";

export { RESET_PASSWORD_TTL_MINUTES, VERIFY_EMAIL_TTL_MINUTES } from "./token-ttl.ts";

export type CredentialEmailKind = TransactionalEmailKind;

export interface CredentialEmailContent {
  subject: string;
  text: string;
  html: string;
}

export function buildCredentialEmail(
  kind: CredentialEmailKind,
  url?: string,
): CredentialEmailContent {
  return buildTransactionalEmail(kind, url);
}

export async function sendCredentialEmail(input: {
  kind: CredentialEmailKind;
  email: string;
  /** `password_changed` disinda zorunlu. */
  url?: string;
}): Promise<void> {
  try {
    await getSmtpTransport().sendMail({
      from: emailFrom(),
      replyTo: emailReplyTo(),
      to: input.email,
      ...buildCredentialEmail(input.kind, input.url),
    });
  } catch (error) {
    throw toEmailDeliveryError(error);
  }
}

/**
 * Bilgilendirme e-postalari (hos geldin, sifre degisti): islem zaten
 * tamamlanmistir, gonderim hatasi kullanicinin islemini bozmaz. Hata yalnizca
 * kodu ile loglanir (adres/baglanti/token loglanmaz).
 */
export async function sendCredentialNoticeBestEffort(
  input: Parameters<typeof sendCredentialEmail>[0],
): Promise<void> {
  try {
    await sendCredentialEmail(input);
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : "unknown";
    console.error(`[giris] ${input.kind} notice delivery failed: ${code}`);
  }
}

/**
 * Hoş geldin e-postası (karar 0329): yeni hesap açan HER giriş yolu, işlem
 * tamamlandıktan sonra çağırır. E-postası olmayan hesapta (telefon,
 * doğrulanmamış adres) hiçbir şey gönderilmez. Asla fırlatmaz: giriş bozulmaz.
 */
export async function sendWelcomeEmailIfNewUser(result: {
  isNewUser: boolean;
  user: { email: string | null };
}): Promise<void> {
  if (!result.isNewUser || !result.user.email) return;
  let url: string;
  try {
    url = requireAppUrl();
  } catch {
    console.error("[giris] welcome notice delivery failed: ECONFIG");
    return;
  }
  await sendCredentialNoticeBestEffort({ kind: "welcome", email: result.user.email, url });
}
