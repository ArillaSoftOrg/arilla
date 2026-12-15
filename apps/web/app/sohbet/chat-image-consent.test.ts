import { CHAT_IMAGE_CONSENT_VERSION } from "@arilla/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { outcomeForNewChat } from "../home-image-chat.ts";
import { CHAT_ERROR_COPY, errorKindForStatus } from "./chat-copy.ts";
import { ChatImageConsentPrompt, consentSummaryGroups } from "./chat-image-consent.tsx";
import { CHAT_IMAGE_CONSENT_COPY as COPY } from "./chat-image-consent-copy.ts";

const noop = () => {};
const render = (props: { pending?: boolean; error?: boolean } = {}) =>
  renderToStaticMarkup(
    createElement(ChatImageConsentPrompt, {
      open: true,
      pending: props.pending ?? false,
      error: props.error ?? false,
      onAccept: noop,
      onDecline: noop,
    }),
  );

describe("fotoğraf izni penceresi (karar 0101, 0105, 0307)", () => {
  it("onay kutusu yok, önceden işaretli hiçbir şey yok; kabul ve ret ayrı düğmeler", () => {
    const html = render();
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain("checked");
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).toContain(COPY.accept);
    expect(html).toContain(COPY.decline);
  });

  it("kabul ve ret aynı görsel sınıfı taşır (biri öne çıkarılmaz)", () => {
    const classes = [...render().matchAll(/<button[^>]*class="([^"]+)"/g)].map((m) => m[1]);
    expect(classes).toHaveLength(2);
    expect(new Set(classes).size).toBe(1);
  });

  it("bilgilendirme: Gemini, yurt dışı, 90 gün, geri çekme ve aydınlatma bağlantısı", () => {
    const html = render();
    expect(html).toContain("Gemini");
    expect(html).toContain("yurt dışına");
    expect(html).toContain("90 gün");
    expect(html).toContain("geri çekebilirsin");
    expect(html).toContain(`href="${COPY.detailsHref}"`);
  });

  it("doğrulanmamış hukuki beyan içermez (model eğitimi, saklama süresi taahhüdü, sözleşme)", () => {
    const all = JSON.stringify(COPY);
    expect(all).not.toMatch(/eğitim|sözleşme|güvenli bir şekilde|asla|garanti/i);
  });

  it("ALL CAPS ve yasak sözcük yok (CLAUDE.md dil kuralları)", () => {
    const all = JSON.stringify(COPY);
    expect(all.replaceAll("KVKK", "")).not.toMatch(/\b\p{Lu}{4,}\b/u);
    expect(all).not.toMatch(/satın al|dupe|ucuz/i);
  });

  it("bağlı balon (karar 0307): modal değil, karartma yok; başlık/metinle etiketli, gizlilik bağlantıları var", () => {
    const html = renderToStaticMarkup(
      createElement(ChatImageConsentPrompt, {
        open: true,
        previewUrl: "blob:x",
        pending: false,
        error: false,
        onAccept: noop,
        onDecline: noop,
      }),
    );
    expect(html).toMatch(/^<section[^>]*role="dialog"/);
    expect(html).toContain('aria-modal="false"');
    expect(html).toMatch(/aria-labelledby="[^"]+"/);
    expect(html).toMatch(/aria-describedby="[^"]+"/);
    expect(html).not.toContain("<dialog");
    expect(html).not.toContain("backdrop");
    expect(html).toContain(`href="${COPY.privacyHref}"`);
    expect(html).toContain(`href="${COPY.detailsHref}"`);
    expect(COPY.privacyHref).toBe("/hesap/gizlilik");
    // Hiçbir düğme önceden seçili/odaklı değil: odak programatik olarak başlığa gider.
    expect(html).not.toMatch(/<button[^>]*autofocus/i);
  });

  it("başlık ve izin metni aynen korunur; özet yalnızca cümle gruplarına bölünür (karar 0307)", () => {
    expect(COPY.title).toBe("Fotoğrafı eklemek için iznin gerekiyor");
    const groups = consentSummaryGroups(COPY.summary);
    expect(groups.length).toBeGreaterThan(1);
    expect(groups.join(" ")).toBe(COPY.summary);
    const html = render();
    const esc = (text: string) =>
      text
        .replaceAll("&", "&amp;")
        .replaceAll("'", "&#x27;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
    for (const group of groups) expect(html).toContain(`>${esc(group)}</p>`);
    expect(html).toContain(esc(COPY.withdraw));
    expect(html).toContain(esc(COPY.title));
  });

  it("metin değişmediği için rıza sürümü aynı kalır (mevcut izinler geçerli)", () => {
    expect(CHAT_IMAGE_CONSENT_VERSION).toBe("chat-image-2026-10-12");
  });

  it("kapalıyken hiçbir şey çizilmez", () => {
    const html = renderToStaticMarkup(
      createElement(ChatImageConsentPrompt, {
        open: false,
        pending: false,
        error: false,
        onAccept: noop,
        onDecline: noop,
      }),
    );
    expect(html).toBe("");
  });

  it("hata gösterilir", () => {
    expect(render({ error: true })).toContain(COPY.saveError);
    expect(render()).not.toContain(COPY.saveError);
  });

  it("metin sürümü sabittir ve tarih içerir (metin değişince birlikte güncellenir)", () => {
    expect(CHAT_IMAGE_CONSENT_VERSION).toMatch(/^chat-image-\d{4}-\d{2}-\d{2}$/);
  });
});

describe("consent_required durumu", () => {
  it("sohbet içinde ve ana sayfa yolunda anlaşılır hataya çevrilir, yeniden denemeyle geçilmez", () => {
    expect(errorKindForStatus("consent_required")).toBe("consent_required");
    expect(CHAT_ERROR_COPY.consent_required.retry).toBe(false);
    const outcome = outcomeForNewChat({ status: "consent_required" });
    expect(outcome.kind).toBe("error");
    if (outcome.kind === "error") expect(outcome.retry).toBe(false);
  });
});
