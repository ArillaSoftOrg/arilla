"use client";

import {
  Button,
  CompareIcon,
  ImageIcon,
  ImageSearchIcon,
  LinkIcon,
  SearchComposer,
  type SearchComposerAttachment,
  SearchIcon,
} from "@arilla/ui";
import { type ReactNode, useId, useRef, useState } from "react";
import {
  CHAT_UNAVAILABLE_COPY,
  CHAT_UNAVAILABLE_MESSAGES,
  type ChatUnavailableNotice,
} from "./chat-unavailable.ts";
import { homeSearchHref } from "./home-chat-mode.ts";
import { useHomeComposerSubmission } from "./home-composer-submission.ts";
import { HOME_COPY } from "./home-copy.ts";
import { IMAGE_CHAT_COPY } from "./home-image-chat.ts";
import styles from "./home-search-composer.module.css";
import { useHomeTypeToSearch } from "./home-type-to-search-client.ts";
import { useKeyboardFocusRing } from "./lib/keyboard-focus-ring.ts";
import { LoginGateModal } from "./login-gate-modal-client.tsx";

/**
 * Kutunun altindaki yetenek gostergeleri: yalnizca bilgi verir (dugme ya da baglanti degildir,
 * odak almaz). Ikonlar dekoratiftir; anlam metindedir.
 */
const HERO_CAPABILITIES = [
  { key: "discover", Icon: SearchIcon, label: HOME_COPY.heroCapabilityDiscover },
  { key: "compare", Icon: CompareIcon, label: HOME_COPY.heroCapabilityCompare },
  { key: "alternatives", Icon: ImageSearchIcon, label: HOME_COPY.heroCapabilityAlternatives },
] as const;

function HeroCapabilities() {
  return (
    <ul
      // biome-ignore lint/a11y/noRedundantRoles: list-style: none WebKit/VoiceOver'da liste rolünü düşürür.
      role="list"
      aria-label={HOME_COPY.heroCapabilitiesLabel}
      className={styles.capabilities}
    >
      {HERO_CAPABILITIES.map(({ key, Icon, label }) => (
        <li key={key} className={styles.capability}>
          <span className={styles.capabilityIcon} aria-hidden="true">
            <Icon size={18} />
          </span>
          <span className={styles.capabilityLabel}>{label}</span>
        </li>
      ))}
    </ul>
  );
}

/** `startConversationAction` mesajı bu uzunlukta keser. */
const CHAT_MESSAGE_MAX_LENGTH = 1000;

/**
 * Ince istemci (CLAUDE.md kural 6): @arilla/ui'nin generic SearchComposer'ini
 * apps/web'e ozgu sohbet baslatma akisina baglar. Is mantigi tasimaz.
 *
 * Hero sade bir alisveris asistani girisidir: sabit baslik ("Bugün ne arıyorsun?") ve tek satirli
 * kapsul kutu (solda arama ikonu, ortada metin, sagda baglanti, gorsel ve gonder). Kategoriye ozel
 * arka plan gorseli, degisen baslik ve hazir oneri etiketleri yoktur. Kapsul gorunumu yalnizca bu
 * dosyanin CSS modulunde; paylasilan SearchComposer (sohbet ve hizli arama kutulari) degismez.
 *
 * Karar 0091: gorsel ayri bir akis DEGIL, normal mesajin ekidir. Metin, gorsel ve metin+gorsel
 * AYNI hattan gecer: `sendMessage` -> yeni sekmede `/sohbet/yeni` kabugu -> ayni sunucu eylemi.
 * Gorsel secmek hicbir sey gondermez; kutuda onizleme olur. Eski gorsel arama sayfasina hicbir
 * kosulda dusulmez: gorsel ekleme dugmesi yalnizca `imageChat` aciksa vardir.
 *
 * Baglanti dugmesi yeni bir akis ACMAZ: kutuya odaklanir ve bos kutuda yer tutucuyu baglanti
 * ipucuna cevirir. Yapistirilan urun baglantisi mevcut kuralla (`routeProductLinks`) kok cozumleme
 * rotasina gider. Pano okunmaz (izin istemi ve kisisel veri riski yok).
 *
 * Gonderim durumu ve akislari `useHomeComposerSubmission`da TEK ornektir.
 * Sayfa boyunca gorunumu kaplayan ikinci bir fixed composer cizilmez.
 *
 * autoFocus YOK: ilk odak SkipLink'te kalir ve mobilde klavye kendiliginden
 * acilmaz. Masaustunde "tiklamadan yaz" (karar 0377) `useHomeTypeToSearch` ile saglanir:
 * odak yalniz kullanici bir karakter yazinca ya da yapistirinca kutuya gecer.
 */
export function HomeSearchComposer({
  startChat,
  chatInNewTab = false,
  imageChat = false,
  imageEntryAvailable = false,
  imageConsent = false,
  linkChat = false,
  searchClassName,
  afterSearch,
  notice = null,
}: {
  /** Karar 0299: sohbet acilamadi; mesaj kutuda kalir, neden ve iki secenek gosterilir. */
  notice?: ChatUnavailableNotice | null;
  /** Ilk ekrandaki baslik; arama davranisindan bagimsiz sunum. */
  searchClassName?: string;
  /** Ana kutunun altinda gosterilen yardim baglantisi. */
  afterSearch?: ReactNode;
  /**
   * Konuşmalı keşif açıkken (karar 0074) ve kullanıcı girişliyken: kutu arama turu
   * yerine bu sunucu eylemini çalıştırır (sohbet oluşturur, `/sohbet/[id]`ye
   * yönlendirir). Verilmezse: native GET `/sohbet?q=` (arama turu, karar 0176).
   */
  startChat?: (formData: FormData) => void | Promise<void>;
  /**
   * true ise mesaj gönderimi (Enter, buton) yeni sekmede sohbet kabuğunu açar;
   * sohbeti o sekme oluşturur. Ana sayfa sekmesi yerinde kalır. Metin, görsel ve
   * metin+görsel için aynı.
   */
  chatInNewTab?: boolean;
  /**
   * Karar 0078/0091: true ise "+" ile fotoğraf eklenebilir. Fotoğraf seçmek hemen
   * göndermez; kutuda önizleme olarak bekler ve Enter/Gönder ile metinle birlikte TEK
   * mesaj olarak, metinle aynı geçişle sohbete gider. false/verilmezse "+" hiç görünmez.
   */
  imageChat?: boolean;
  /** Fotoğraf özelliği açık ama anonim kullanıcıysa giriş kapısını gösterir. */
  imageEntryAvailable?: boolean;
  /** Karar 0101: gecerli acik riza var mi (yoksa dosya secilince bilgilendirme sorulur). */
  imageConsent?: boolean;
  /** Karar 0334: sohbette link bu hesapta acik; tek basina link de sohbeti acar. */
  linkChat?: boolean;
}) {
  const photoButtonId = useId();
  const inputId = useId();
  useHomeTypeToSearch(inputId);
  const sceneRef = useKeyboardFocusRing<HTMLDivElement>();
  const submission = useHomeComposerSubmission({
    chatInNewTab,
    imageChat,
    imageConsent,
    // Karar 0309: izin balonu kutudaki bekleyen fotograf onizlemesini isaret eder.
    consentAnchor: () =>
      document.getElementById(inputId)?.closest("form")?.querySelector(":scope > div > img") ??
      null,
  });
  const { chatError, staged, sending, stageFile, removeStaged, startInNewTab, startImageMessage } =
    submission;
  const [linkHint, setLinkHint] = useState(false);

  function focusForLink() {
    const input = document.getElementById(inputId);
    if (!(input instanceof HTMLTextAreaElement)) return;
    if (input.value.trim() === "") setLinkHint(true);
    input.focus();
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }

  // Karar 0309: riza bekleyen fotograf kutuda YALNIZ yerel onizleme olarak durur; gonderilemez
  // (Gonder izin balonuna odak tasir), carpi fotografi ve balonu kaldirir (kayit yazilmaz).
  const attachment: SearchComposerAttachment | null = !imageChat
    ? null
    : staged
      ? {
          previewUrl: staged.url,
          alt: IMAGE_CHAT_COPY.previewAlt,
          removeLabel: IMAGE_CHAT_COPY.removeLabel,
          onRemove: removeStaged,
          onSubmit: (text) => startImageMessage(text, staged),
          pending: sending,
        }
      : submission.consentPreviewUrl
        ? {
            previewUrl: submission.consentPreviewUrl,
            alt: IMAGE_CHAT_COPY.previewAlt,
            removeLabel: IMAGE_CHAT_COPY.removeLabel,
            onRemove: submission.cancelConsent,
            submitDisabled: true,
            onSubmit: () => {
              submission.focusConsent();
              return false;
            },
          }
        : null;
  const onSubmitText = chatInNewTab ? startInNewTab : undefined;
  const photoIcon = <ImageIcon size={20} />;

  return (
    <>
      <LoginGateModal
        open={submission.loginOpen}
        onClose={submission.closeLogin}
        title="Fotoğrafla aramaya devam et"
        description="Aynı ve benzer ürünleri bulup seçenekleri karşılaştırmak için giriş yap."
        compact
      />
      {submission.consentDialog}
      <div ref={sceneRef} className={styles.heroScene}>
        <SearchComposer
          key={notice?.draft ?? "composer"}
          defaultValue={notice?.draft}
          action={startChat}
          onSubmitText={onSubmitText}
          placeholder={linkHint ? HOME_COPY.heroLinkPlaceholder : HOME_COPY.heroPlaceholder}
          inputId={inputId}
          inputLabel={HOME_COPY.searchInputLabel}
          submitLabel={HOME_COPY.searchSubmitLabel}
          routeProductLinks
          inlineLinkMaxLength={linkChat && startChat ? CHAT_MESSAGE_MAX_LENGTH : 0}
          beforeSearch={
            <div className={styles.heroIntro}>
              <h1 id="anasayfa-baslik" className={styles.heroTitle}>
                {HOME_COPY.heroTitle}
              </h1>
              <p className={styles.heroTagline}>{HOME_COPY.heroTagline}</p>
            </div>
          }
          searchClassName={[searchClassName, styles.heroSearch].filter(Boolean).join(" ")}
          searchContentClassName={styles.heroContent}
          afterSearch={
            notice ? (
              <>
                <div className={styles.unavailableActions}>
                  {startChat ? (
                    <form action={startChat}>
                      <input type="hidden" name="q" value={notice.draft} />
                      <Button type="submit" variant="accent">
                        {CHAT_UNAVAILABLE_COPY.retry}
                      </Button>
                    </form>
                  ) : null}
                  <a className={styles.unavailableLink} href={homeSearchHref(notice.draft)}>
                    {CHAT_UNAVAILABLE_COPY.classicSearch}
                  </a>
                </div>
                <HeroCapabilities />
                {afterSearch}
              </>
            ) : (
              <>
                <HeroCapabilities />
                {afterSearch}
              </>
            )
          }
          statusMessage={chatError ?? (notice ? CHAT_UNAVAILABLE_MESSAGES[notice.reason] : null)}
          busyMessage={sending ? IMAGE_CHAT_COPY.sending : null}
          photoButtonId={photoButtonId}
          secondaryActions={
            <Button
              type="button"
              variant="ghost"
              aria-label={HOME_COPY.heroLinkLabel}
              disabled={sending}
              onClick={focusForLink}
            >
              <LinkIcon size={20} />
            </Button>
          }
          // Kapsul kutuda eylemler yalniz ikondur; erisilebilir ad (ve ipucu) aria-label'dadir.
          photo={
            imageChat
              ? {
                  label: staged ? IMAGE_CHAT_COPY.replaceLabel : HOME_COPY.heroImageLabel,
                  onFileSelected: stageFile,
                  disabled: sending,
                  icon: photoIcon,
                }
              : undefined
          }
          leadingAction={
            imageEntryAvailable && !imageChat
              ? {
                  label: HOME_COPY.heroImageLabel,
                  onClick: submission.openLogin,
                  icon: photoIcon,
                }
              : undefined
          }
          attachment={attachment}
        />
      </div>
    </>
  );
}
