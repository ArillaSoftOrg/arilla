/**
 * Ortak işlemsel e-posta yerleşimi: tek `renderEmail` tüm şablonların HTML ve
 * düz metin çıktısını üretir. Dinamik her değer `escapeHtml`'den geçer; renkler
 * yalnızca `theme.ts`'ten gelir.
 *
 * İstemci uyumu: tablo tabanlı, satır içi stil (Gmail/Outlook), `<style>` yalnızca
 * mobil daraltma ve koyu mod için (`prefers-color-scheme` → Apple Mail/Gmail,
 * `[data-ogsc]` → Outlook.com). Harici görsel, font ya da betik yok: marka
 * kelime işareti metindir (resim engelleyen istemcilerde de görünür).
 *
 * Yerleşim sırası: marka → (üst etiket) → başlık → paragraflar → (ayrıntı tablosu)
 * → (madde listesi) → (düğme + düz bağlantı) → (kapanış paragrafları) → (güvenlik notu);
 * kartın altında altbilgi ve isteğe bağlı destek satırı.
 */
import { LEGAL_IDENTITY } from "../config/legal-identity.ts";
import { escapeHtml } from "./escape-html.ts";
import { EMAIL_DARK, EMAIL_FONT_STACK, EMAIL_LIGHT, type EmailPalette } from "./theme.ts";

export const EMAIL_BRAND = LEGAL_IDENTITY.brandName;

export interface EmailAction {
  label: string;
  url: string;
}

/** Ayrıntı tablosunun bir satırı ("Kategori: Teknik sorun"). */
export interface EmailDetail {
  label: string;
  value: string;
}

export interface EmailSpec {
  subject: string;
  /** Gelen kutusu önizleme metni (gövdede görünmez). */
  preheader: string;
  /** Başlığın üstünde küçük bağlam etiketi ("Fiyat alarmı", "Ekip bildirimi"). */
  eyebrow?: string;
  title: string;
  paragraphs: readonly string[];
  /** Etiketli kısa değerler; paragraflardan sonra çerçeveli tabloda gösterilir. */
  details?: readonly EmailDetail[];
  /** Madde işaretli kısa liste (hoş geldin e-postasında özellikler). */
  highlights?: readonly string[];
  /** Ana düğme; verilirse düz metin bağlantısı da eklenir. */
  action?: EmailAction;
  /** Düğmeden sonra gelen paragraflar (ör. "Bu e-postayı yanıtlayabilirsin"). */
  closing?: readonly string[];
  /** "Sen yapmadıysan..." gibi güvenlik bilgisi; kutu içinde gösterilir. */
  security?: readonly string[];
  /** Altbilgi cümlesi; verilmezse hesap işlemi cümlesi kullanılır (karar 0222: form bildirimleri). */
  footer?: string;
  /**
   * Altbilgideki destek satırı (`LEGAL_IDENTITY.supportEmail`). Varsayılan açık; ekip içi
   * bildirimlerde kapatılır.
   */
  showSupport?: boolean;
}

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}

const L: EmailPalette = EMAIL_LIGHT;
const D: EmailPalette = EMAIL_DARK;

/**
 * Önizleme metninden sonra gövdenin gelen kutusu satırına sızmasını engelleyen dolgu
 * (görünmez boşluk + sıfır genişlikli birleştirmeyen karakter dizisi).
 */
const PREHEADER_FILLER = "&#8199;&#847;&zwnj;&nbsp;".repeat(40);

/** Satır içi stil değerleri: açık tema; koyu tema sınıflarla ezilir. */
function darkCss(): string {
  return [
    `.em-page{background-color:${D.page} !important}`,
    `.em-card{background-color:${D.card} !important;border-color:${D.line} !important}`,
    `.em-ink{color:${D.ink} !important}`,
    `.em-sec{color:${D.inkSecondary} !important}`,
    `.em-muted{color:${D.inkMuted} !important}`,
    `.em-rule{border-color:${D.line} !important}`,
    `.em-note{background-color:${D.surface} !important;border-color:${D.line} !important}`,
    `.em-btn{background-color:${D.accent} !important}`,
    `.em-btn a{color:${D.accentForeground} !important}`,
    `.em-link{color:${D.ink} !important}`,
  ].join("");
}

function outlookDarkCss(): string {
  const rules = darkCss().split("}").filter(Boolean);
  return rules.map((rule) => `[data-ogsc] ${rule}}`).join("");
}

function headerHtml(): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px"><tr><td class="em-ink em-rule" style="padding:0 0 20px;border-bottom:1px solid ${L.line};font-size:22px;line-height:28px;font-style:italic;font-weight:600;letter-spacing:-0.2px;color:${L.ink}">${escapeHtml(EMAIL_BRAND)}</td></tr></table>`;
}

function eyebrowHtml(text: string): string {
  return `<p class="em-muted" style="margin:0 0 8px;font-size:13px;line-height:18px;font-weight:600;letter-spacing:0.2px;color:${L.inkMuted}">${escapeHtml(text)}</p>`;
}

function paragraphHtml(text: string): string {
  return `<p class="em-sec" style="margin:0 0 16px;font-size:16px;line-height:24px;color:${L.inkSecondary}">${escapeHtml(text)}</p>`;
}

/**
 * Bağımsız ("bulletproof") düğme: Outlook `<a>` dolgusunu yok saydığı için dolgu
 * `mso-padding-alt` ile hücreye de verilir; diğer istemciler bağlantının dolgusunu kullanır.
 */
function buttonHtml(action: EmailAction): string {
  const url = escapeHtml(action.url);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 20px"><tr><td class="em-btn" bgcolor="${L.accent}" style="border-radius:999px;background-color:${L.accent};mso-padding-alt:14px 28px"><a href="${url}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 28px;font-family:${EMAIL_FONT_STACK};font-size:16px;line-height:20px;font-weight:600;color:${L.accentForeground};text-decoration:none;border-radius:999px">${escapeHtml(action.label)}</a></td></tr></table>`;
}

function fallbackLinkHtml(action: EmailAction): string {
  const url = escapeHtml(action.url);
  return `<p class="em-muted" style="margin:0 0 24px;font-size:13px;line-height:20px;color:${L.inkMuted}">Düğme çalışmazsa bu bağlantıyı tarayıcına yapıştır:<br><a class="em-link" href="${url}" target="_blank" rel="noopener" style="color:${L.ink};word-break:break-all">${url}</a></p>`;
}

function detailsHtml(details: readonly EmailDetail[]): string {
  const rows = details
    .map((detail, index) => {
      const border = index === 0 ? "" : `border-top:1px solid ${L.line};`;
      return `<tr><td class="em-muted em-rule" valign="top" width="34%" style="padding:12px 12px 12px 16px;${border}font-size:14px;line-height:20px;color:${L.inkMuted}">${escapeHtml(detail.label)}</td><td class="em-ink em-rule" valign="top" style="padding:12px 16px 12px 0;${border}font-size:14px;line-height:20px;font-weight:600;color:${L.ink};word-break:break-word">${escapeHtml(detail.value)}</td></tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="em-note" bgcolor="${L.surface}" style="margin:0 0 24px;border:1px solid ${L.line};border-radius:12px;background-color:${L.surface};border-collapse:separate">${rows}</table>`;
}

function securityHtml(lines: readonly string[]): string {
  const body = lines
    .map(
      (line, index) =>
        `<p class="em-sec" style="margin:${index === 0 ? "0" : "8px"} 0 0;font-size:14px;line-height:21px;color:${L.inkSecondary}">${escapeHtml(line)}</p>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 0"><tr><td class="em-note" bgcolor="${L.surface}" style="padding:16px 18px;border:1px solid ${L.line};border-radius:12px;background-color:${L.surface}">${body}</td></tr></table>`;
}

function highlightsHtml(items: readonly string[]): string {
  const rows = items
    .map(
      (item) =>
        `<tr><td class="em-sec" valign="top" style="padding:0 10px 10px 0;font-size:16px;line-height:24px;color:${L.inkSecondary}">&bull;</td><td class="em-sec" style="padding:0 0 10px;font-size:16px;line-height:24px;color:${L.inkSecondary}">${escapeHtml(item)}</td></tr>`,
    )
    .join("");
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px">${rows}</table>`;
}

function supportAddress(): string | null {
  return LEGAL_IDENTITY.supportEmail?.trim() || null;
}

function supportHtml(): string {
  const support = supportAddress();
  if (!support) return "";
  // Bağlantı değil düz metin: bazı e-postalar bilerek hiç bağlantı taşımaz (ör. "şifren değişti").
  return `<br>Sorun mu var? ${escapeHtml(support)} adresine yazabilirsin.`;
}

export function renderEmail(spec: EmailSpec): RenderedMail {
  const footerText =
    spec.footer ??
    `${EMAIL_BRAND} hesabınla ilgili bir işlem nedeniyle gönderildi. Bu ileti işlemseldir; reklam içermez.`;
  const showSupport = spec.showSupport ?? true;

  const body = [
    headerHtml(),
    spec.eyebrow ? eyebrowHtml(spec.eyebrow) : "",
    `<h1 class="em-ink" style="margin:0 0 16px;font-size:24px;line-height:31px;font-weight:600;letter-spacing:-0.2px;color:${L.ink}">${escapeHtml(spec.title)}</h1>`,
    spec.paragraphs.map(paragraphHtml).join(""),
    spec.details?.length ? detailsHtml(spec.details) : "",
    spec.highlights?.length ? highlightsHtml(spec.highlights) : "",
    spec.action ? buttonHtml(spec.action) + fallbackLinkHtml(spec.action) : "",
    spec.closing?.length ? spec.closing.map(paragraphHtml).join("") : "",
    spec.security?.length ? securityHtml(spec.security) : "",
  ].join("");

  const html = `<!doctype html><html lang="tr" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(spec.subject)}</title><style>:root{color-scheme:light dark;supported-color-schemes:light dark}body{margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}@media only screen and (max-width:600px){.em-wrap{padding:12px 8px !important}.em-card{padding:28px 20px !important;border-radius:12px !important}.em-card h1{font-size:22px !important;line-height:28px !important}}@media (prefers-color-scheme:dark){${darkCss()}}${outlookDarkCss()}</style></head><body class="em-page" style="margin:0;padding:0;background-color:${L.page}"><div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${L.page}">${escapeHtml(spec.preheader)}${PREHEADER_FILLER}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="em-page" bgcolor="${L.page}" style="background-color:${L.page}"><tr><td align="center" class="em-wrap" style="padding:32px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td class="em-card" bgcolor="${L.card}" style="padding:32px 32px 36px;border:1px solid ${L.line};border-radius:16px;background-color:${L.card};font-family:${EMAIL_FONT_STACK}">${body}</td></tr><tr><td class="em-muted" style="padding:20px 16px 0;font-family:${EMAIL_FONT_STACK};font-size:12px;line-height:18px;color:${L.inkMuted};text-align:center">${escapeHtml(footerText)}${showSupport ? supportHtml() : ""}</td></tr></table></td></tr></table></body></html>`;

  const textParts: string[] = [];
  if (spec.eyebrow) textParts.push(spec.eyebrow);
  textParts.push(spec.title, "", ...spec.paragraphs.flatMap((p) => [p, ""]));
  if (spec.details?.length) {
    textParts.push(...spec.details.map((d) => `${d.label}: ${d.value}`), "");
  }
  if (spec.highlights?.length) textParts.push(...spec.highlights.map((h) => `- ${h}`), "");
  if (spec.action) textParts.push(`${spec.action.label}: ${spec.action.url}`, "");
  if (spec.closing?.length) textParts.push(...spec.closing.flatMap((p) => [p, ""]));
  if (spec.security?.length) textParts.push(...spec.security.flatMap((s) => [s, ""]));
  textParts.push("—", footerText);
  const support = showSupport ? supportAddress() : null;
  if (support) textParts.push(`Sorun mu var? ${support} adresine yazabilirsin.`);

  return { subject: spec.subject, html, text: textParts.join("\n") };
}
