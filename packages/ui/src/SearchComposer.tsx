"use client";

import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
} from "react";
import { Button } from "./Button.tsx";
import { resolveComposerSubmit } from "./composer-submit.ts";
import { ArrowRightIcon, CloseIcon, ImageIcon, PlusIcon } from "./icons.tsx";
import { joinClassNames, listRole } from "./layout.ts";
import { PhotoUploadButton } from "./PhotoUploadButton.tsx";
import { ProductCard } from "./ProductCard.tsx";
import styles from "./SearchComposer.module.css";

export interface SearchComposerPhoto {
  /** Erisilebilir ad ("Fotoğraf yükle"; yuklenirken "Benzerlerini arıyoruz"). */
  label: string;
  onFileSelected: (file: File) => void;
  disabled?: boolean;
  /** Istege bagli sunum ikonu; verilmezse mevcut resim ikonu kullanilir. */
  icon?: ReactNode;
}

/**
 * Gonderilmeden once kutuda duran fotograf (karar 0078). Verilirse Enter/Gonder,
 * metin (bos olabilir) + fotografi TEK eylemle `onSubmit`e verir; form yonlenmez.
 * Secme/yukleme mantigi cagiran tarafta (apps/web).
 */
export interface SearchComposerAttachment {
  previewUrl: string;
  /** Onizlemenin erisilebilir metni. */
  alt: string;
  removeLabel: string;
  onRemove: () => void;
  /** `true` (ya da cozulurse) donerse girdi temizlenir. Cagiran hatayi kendisi gosterir. */
  onSubmit: (text: string) => boolean | Promise<boolean>;
  /** Gonderim suruyor: girdi, kaldirma ve gonder kapali. */
  pending?: boolean;
  /**
   * Ek henuz gonderilemez (orn. izin bekleniyor): yalniz gonder dugmesi pasif gorunur ve
   * tiklanamaz; girdi ve kaldirma acik kalir. Enter yine `onSubmit`e gider (cagiran karar verir).
   */
  submitDisabled?: boolean;
}

/**
 * Enter yalnizca IME birlestirmesini onaylamak icinse (CJK, bazi mobil klavyeler,
 * Safari'nin `keyCode 229`'u) formu gondermemeli.
 */
export function isImeEnter(event: {
  key: string;
  isComposing?: boolean;
  keyCode?: number;
}): boolean {
  return event.key === "Enter" && (event.isComposing === true || event.keyCode === 229);
}

/** Kutu en fazla bu kadar satira buyur; fazlasi kutunun icinde kayar. */
export const COMPOSER_MAX_LINES = 4;

/**
 * Tek satirlik girdinin semantigi korunur: yapistirilan satir sonlari bosluga
 * doner (Enter her zaman gonderir; metin yalnizca sarilarak cok satira yayilir).
 */
export function flattenComposerText(value: string): string {
  return value.replace(/\r\n?|\n/g, " ");
}

export interface SearchComposerRecentProduct {
  productId: number;
  href: string;
  title: string;
  imageUrl: string | null;
  minPrice: number | null;
  offerCount: number;
  brandName?: string | null;
}

export interface SearchComposerProps {
  /**
   * docs/routes.md: "/ara?q=..." - SearchForm ile ayni sozlesme. Bir fonksiyon
   * (server action) verilirse form GET yerine onu calistirir (karar 0074:
   * sohbet baslatir); JS'siz de calisir.
   */
  action?: string | ((formData: FormData) => void | Promise<void>);
  /**
   * Verilirse metin gonderimi (Enter, buton, ornek cip) bu isleyiciye gider ve form
   * yonlendirmez. Isleyici kullanici hareketi SIRASINDA senkron cagrilir (yeni sekme
   * `window.open` popup engelleyiciye takilmaz). `true` donerse (ya da cozulurse) girdi temizlenir.
   */
  onSubmitText?: (text: string) => boolean | Promise<boolean>;
  name?: string;
  defaultValue?: string;
  placeholder: string;
  /** Girdinin erisilebilir adi; verilmezse `placeholder`. */
  inputLabel?: string;
  submitLabel: string;
  autoFocus?: boolean;
  /** Fotograf yukleme - verilirse kutunun icinde ikon dugmesi olarak cizilir.
   * Yukleme mantigi cagiran tarafta (apps/web). */
  photo?: SearchComposerPhoto;
  /** Ana kutuda fotograf dugmesinin etiketini ikonun yaninda gosterir. */
  showPhotoLabel?: boolean;
  /** Karar 0078: kutuda bekleyen, henuz gonderilmemis fotograf. */
  attachment?: SearchComposerAttachment | null;
  /** Yukleme hatasi gibi durum mesaji - role="alert", kutunun altinda. */
  statusMessage?: string | null;
  /** Devam eden islem (fotograf araniyor) - role="status", kibar duyuru. */
  busyMessage?: string | null;
  /** Arama bolgesinin basinda istege bagli baslik/gorsel. */
  beforeSearch?: ReactNode;
  /** Formun icinde, eylemlerin altinda istege bagli ikincil kontroller. */
  composerFooter?: ReactNode;
  /** Yalnizca ana arama bolgesinin duzeni; son bakilanlari kapsamaz. */
  searchClassName?: string;
  /** Baslik ve formu ortak bir yerlesim/sticky katmaninda toplamak icin. */
  searchContentClassName?: string;
  /** Arama ve durum mesajlarindan sonra, son bakilanlardan once istege bagli icerik. */
  afterSearch?: ReactNode;
  /** "Alışverişe devam et": son görüntülenen ürünler (aynı `ProductCard`, hesap sayfasıyla ortak). */
  recentProducts?: readonly SearchComposerRecentProduct[];
  /**
   * Verilirse "Alışverişe devam et" satırı yerine bu içerik çizilir (başlık ve
   * `recentProducts` boşluk koşulu aynı kalır); çağıran uygulama kartları kendi
   * ızgarasıyla (Keşfet masonry, karar 0254) sunar.
   */
  recentSlot?: (labelledBy: string | undefined) => ReactNode;
  /** Son bakilan urunun TL fiyati yoksa urun sayfasina yonelten kisa etiket. */
  recentPriceLabel?: string;
  chipsTitle?: string;
  /** Mağaza sayısı metni (docs/copy.md `search.offer_count`); çağıran sağlar. */
  offerCountLabel?: (count: number) => string;
  /** true ise http(s) veya www. ile baslayan girdiler kok link cozumleme rotasina gider. */
  routeProductLinks?: boolean;
  /**
   * Bu uzunluga kadarki baglantilar `routeProductLinks`e girmez, normal mesaj gibi gonderilir
   * (karar 0334: sohbet linki acik hesapta tek basina link de sohbette acilir). Daha uzunu
   * mesaj siniri yuzunden kesilecegi icin yine link rotasina gider.
   */
  inlineLinkMaxLength?: number;
  /**
   * Karar 0093: `mini` = yuzen hizli arama (tek satir, kompakt). Gonderim
   * kurallari ve yonlendirme ana kutuyla AYNI (bu bilesen); yalnizca gorunum degisir.
   */
  variant?: "default" | "mini";
  /** `<search>` bolgesinin erisilebilir adi (sayfada birden fazla arama varsa). */
  landmarkLabel?: string;
  /** Girdinin kimligi (baska bir kontrol odagi buraya tasiyabilsin). */
  inputId?: string;
  /** Fotograf dugmesinin kimligi. */
  photoButtonId?: string;
  /**
   * Verilirse fotograf dugmesi yerine cizilen "+" eylemi (orn. hizli aramada ana
   * kutuya gidip fotograf eklemek). Dosya secimi yapmaz.
   */
  leadingAction?: { label: string; onClick: () => void; disabled?: boolean; icon?: ReactNode };
  /**
   * Istege bagli ek eylem dugmeleri (orn. ana sayfada "Ürün bağlantısı ekle"): kontrol satirinda,
   * fotograf eyleminden ONCE cizilir; boylece gorsel ve Tab sirasi ayni kalir. Verilmezse cikti
   * birebir ayni (diger kutular etkilenmez).
   */
  secondaryActions?: ReactNode;
  /**
   * false: durum/hata metni gorunur ama canli bolge olarak duyurulmaz (ayni
   * metni duyuran baska bir kutu sayfadaysa cift duyuru olmasin). Varsayilan true.
   */
  announce?: boolean;
}

/**
 * docs/pages.md "/": ana sayfanin ana eylemi olan buyuk arama kutusu.
 * SearchForm.tsx'in JS'siz native GET sozlesmesini korur - form onSubmit
 * normal metinde /ara?q=...'e native submit yapar (Enter dahil). Ana sayfa
 * opt-in verdiginde ürün linkleri kok catch-all cozumleme rotasina tasinir.
 * Chip tiklamasi girdiyi doldurup ayni submit'i requestSubmit() ile tetikler.
 *
 * Gorunum (design.md "Kutu modeli"): `--radius-lg` yuzey, `--line-strong`
 * kontrol siniri + `--shadow-xs` dinlenme, `focus-within`'de `--shadow-sm`;
 * girdi odaginda kutu `--focus-ring` tasir (girdinin kendi outline'i yok).
 */
export function SearchComposer({
  action = "/",
  name = "q",
  defaultValue,
  placeholder,
  inputLabel,
  submitLabel,
  autoFocus = false,
  photo,
  showPhotoLabel = false,
  attachment,
  statusMessage,
  busyMessage,
  beforeSearch,
  composerFooter,
  searchClassName,
  searchContentClassName,
  afterSearch,
  recentProducts,
  recentSlot,
  recentPriceLabel,
  chipsTitle,
  offerCountLabel,
  routeProductLinks = false,
  inlineLinkMaxLength = 0,
  onSubmitText,
  variant = "default",
  landmarkLabel,
  inputId,
  photoButtonId,
  leadingAction,
  secondaryActions,
  announce = true,
}: SearchComposerProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const chipsTitleId = useId();
  const submittingRef = useRef(false);

  function productLinkFromInput(value: string): string | null {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const candidate = /^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed;
    let url: URL;
    try {
      url = new URL(candidate);
    } catch {
      return null;
    }
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  }

  /** Gerektiginde buyur: icerik yuksekligi, `COMPOSER_MAX_LINES` satirla sinirli (CSS max-height). */
  function resize() {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }

  function clearInput() {
    if (!inputRef.current) return;
    inputRef.current.value = "";
    resize();
  }

  // Ilk boyama oncesi: varsayilan deger (ya da tarayicinin geri yukledigi metin) sigsin.
  useLayoutEffect(resize, []);

  // Eski `<input type="search">` davranisi: Enter (Shift'li de) formu gonderir, satir eklemez.
  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (isImeEnter(event.nativeEvent)) return;
    formRef.current?.requestSubmit();
  }

  function handleInput() {
    const input = inputRef.current;
    if (!input) return;
    if (/[\r\n]/.test(input.value)) input.value = flattenComposerText(input.value);
    resize();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (attachment) {
      // Fotograf + metin tek mesaj: native GET/server action yolu kullanilmaz.
      event.preventDefault();
      const text = (inputRef.current?.value ?? "").trim();
      // Metin bos olabilir (yalniz fotograf); ayni kural sohbet ici kutuda da gecerli.
      const decision = resolveComposerSubmit({
        text,
        hasImage: true,
        busy: attachment.pending || submittingRef.current,
      });
      if (decision === "noop") return;
      submittingRef.current = true;
      void Promise.resolve(attachment.onSubmit(text))
        .then((ok) => {
          if (ok) clearInput();
        })
        .catch(() => undefined)
        .finally(() => {
          submittingRef.current = false;
        });
      return;
    }
    if (routeProductLinks) {
      const productLink = productLinkFromInput(inputRef.current?.value ?? "");
      if (productLink && productLink.length > inlineLinkMaxLength) {
        event.preventDefault();
        window.location.assign(`/${encodeURIComponent(productLink)}`);
        return;
      }
    }
    if (onSubmitText) {
      event.preventDefault();
      const text = (inputRef.current?.value ?? "").trim();
      if (
        resolveComposerSubmit({ text, hasImage: false, busy: submittingRef.current }) === "noop"
      ) {
        return;
      }
      submittingRef.current = true;
      void Promise.resolve(onSubmitText(text))
        .then((ok) => {
          if (ok) clearInput();
        })
        .finally(() => {
          submittingRef.current = false;
        });
      return;
    }
    // Sohbet baslatan form (server action): cift tiklama/Enter ikinci bir sohbet acmasin.
    if (typeof action !== "string") {
      if (submittingRef.current) {
        event.preventDefault();
        return;
      }
      submittingRef.current = true;
      setTimeout(() => {
        submittingRef.current = false;
      }, 4000);
    }
  }

  return (
    <div className={styles.wrapper}>
      <search aria-label={landmarkLabel} className={searchClassName}>
        <div className={searchContentClassName ?? styles.searchContent}>
          {beforeSearch}
          <form
            ref={formRef}
            action={action}
            method={typeof action === "string" ? "get" : undefined}
            onSubmit={handleSubmit}
            className={variant === "mini" ? `${styles.box} ${styles.boxMini}` : styles.box}
            data-variant={variant}
            aria-busy={busyMessage || attachment?.pending ? true : undefined}
          >
            {attachment ? (
              <div className={styles.attachment}>
                <img
                  className={styles.attachmentImage}
                  src={attachment.previewUrl}
                  alt={attachment.alt}
                />
                <button
                  type="button"
                  className={styles.attachmentRemove}
                  aria-label={attachment.removeLabel}
                  disabled={attachment.pending}
                  onClick={attachment.onRemove}
                >
                  <CloseIcon />
                </button>
              </div>
            ) : null}
            <textarea
              data-clarity-mask="True"
              ref={inputRef}
              id={inputId}
              rows={1}
              name={name}
              defaultValue={defaultValue}
              placeholder={placeholder}
              aria-label={inputLabel ?? placeholder}
              autoComplete="off"
              enterKeyHint={attachment ? "send" : "search"}
              readOnly={attachment?.pending}
              onKeyDown={handleKeyDown}
              onInput={handleInput}
              // biome-ignore lint/a11y/noAutofocus: opt-in prop, sadece ana sayfada true.
              autoFocus={autoFocus}
              className={styles.input}
            />
            {/* Alt satir: ek solda, gonder sagda (fotograf kapaliyken de sagda kalir). */}
            <div className={styles.actions}>
              {secondaryActions}
              {leadingAction ? (
                <Button
                  id={photoButtonId}
                  type="button"
                  variant="ghost"
                  aria-label={leadingAction.label}
                  disabled={leadingAction.disabled}
                  onClick={leadingAction.onClick}
                  className={joinClassNames(
                    styles.photoButton,
                    showPhotoLabel && styles.photoButtonLabeled,
                  )}
                >
                  {leadingAction.icon ?? <PlusIcon />}
                  {showPhotoLabel ? <span data-photo-label="">{leadingAction.label}</span> : null}
                </Button>
              ) : photo ? (
                <PhotoUploadButton
                  id={photoButtonId}
                  iconOnly={!showPhotoLabel}
                  icon={photo.icon ?? <ImageIcon />}
                  label={photo.label}
                  onFileSelected={photo.onFileSelected}
                  disabled={photo.disabled || attachment?.pending}
                  variant="ghost"
                  className={joinClassNames(
                    styles.photoButton,
                    showPhotoLabel && styles.photoButtonLabeled,
                  )}
                />
              ) : null}
              <Button
                type="submit"
                variant="accent"
                aria-label={submitLabel}
                disabled={attachment?.pending || attachment?.submitDisabled}
                className={styles.submit}
              >
                <span className={styles.submitLabel}>{submitLabel}</span>
                <ArrowRightIcon />
              </Button>
            </div>
            {composerFooter}
          </form>
        </div>
      </search>

      {statusMessage ? (
        <p role={announce ? "alert" : undefined} className={styles.status}>
          {statusMessage}
        </p>
      ) : null}
      {announce ? (
        <p role="status" className={styles.busy}>
          {busyMessage ?? ""}
        </p>
      ) : null}

      {afterSearch}

      {recentProducts && recentProducts.length > 0 ? (
        <div className={styles.chipsSection}>
          {chipsTitle ? (
            <p id={chipsTitleId} className={styles.chipsTitle}>
              {chipsTitle}
            </p>
          ) : null}
          {recentSlot ? (
            recentSlot(chipsTitle ? chipsTitleId : undefined)
          ) : (
            <ul
              // list-style:none WebKit'te liste rolunu dusurur; rol acikca verilir.
              role={listRole("ul", undefined)}
              aria-labelledby={chipsTitle ? chipsTitleId : undefined}
              className={styles.recentRow}
            >
              {recentProducts.map((item) => (
                <li key={item.productId} className={styles.recentItem}>
                  <ProductCard
                    quiet={false}
                    href={item.href}
                    title={item.title}
                    imageUrl={item.imageUrl}
                    minPrice={item.minPrice}
                    priceLabel={recentPriceLabel}
                    offerCount={item.offerCount > 0 ? item.offerCount : undefined}
                    offerCountLabel={offerCountLabel}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
