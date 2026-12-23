import {
  ArrowUpIcon,
  Button,
  CloseIcon,
  PhotoUploadButton,
  PlusIcon,
  VisuallyHidden,
} from "@arilla/ui";
import Image from "next/image";
import type { FormEvent, KeyboardEvent, RefObject } from "react";
import { CHAT_COPY } from "./chat-copy.ts";
import styles from "./sohbet.module.css";

/**
 * Sohbet kabugunun ortak parcalari: `/sohbet/yeni` (onyukleme) ve
 * `/sohbet/[id]` (`ChatInteractive`, `ChatThread`) AYNI isaretlemeyi kullanir;
 * gecis sirasinda yerlesim kaymasi olmaz. Is mantigi yok.
 */

export function ChatUserRow({ text, imageSrc }: { text: string; imageSrc?: string | null }) {
  return (
    <li className={`${styles.row} ${styles.rowUser}`}>
      <VisuallyHidden as="span">{CHAT_COPY.userLabel}: </VisuallyHidden>
      {imageSrc ? (
        // Karar 0078: fotograf ve metin TEK mesajdir; ayni balonun icinde.
        <div className={`${styles.bubble} ${styles.bubbleUser} ${styles.bubbleWithImage}`}>
          {/* biome-ignore lint/performance/noImgElement: kimlikli, onbelleksiz ozel rota; next/image optimizasyonu yok. */}
          <img
            className={styles.bubbleImage}
            src={imageSrc}
            alt={CHAT_COPY.attachedPhotoAlt}
            width={512}
            height={512}
            decoding="async"
          />
          {text ? <p className={styles.bubbleText}>{text}</p> : null}
        </div>
      ) : (
        <p className={`${styles.bubble} ${styles.bubbleUser}`}>{text}</p>
      )}
    </li>
  );
}

/** Ilk acilis ve takip turlarinda ayni sakin, erisilebilir bekleme gostergesi. */
export function ChatPendingRow({
  label = CHAT_COPY.thinking,
  detail,
}: {
  label?: string;
  /** Uzun süren işlemde ikinci satır (karar 0306). */
  detail?: string;
}) {
  return (
    <div className={`${styles.row} ${styles.rowAssistant}`}>
      <div className={styles.thinking} role="status" aria-atomic="true">
        <span className={styles.thinkingMascot} aria-hidden="true">
          <Image
            src="/mascot/guide/robot-chat-head-v1.png"
            alt=""
            width={32}
            height={32}
            sizes="32px"
          />
        </span>
        <span className={styles.thinkingLabel}>
          {label}
          {detail ? <span className={styles.thinkingDetail}>{detail}</span> : null}
        </span>
      </div>
    </div>
  );
}

export const CHAT_MESSAGE_MAX = 500;

/**
 * Karar 0091: mesaja eklenecek (henuz gonderilmemis) fotograf. Secmek gondermez; onizleme olur.
 * Ana sayfa kutusuyla ayni anlam: metin bos olabilir, Enter ve Gonder ayni eylemi calistirir.
 */
export interface ChatComposerAttachment {
  /** Onizleme blob adresi; secili fotograf yoksa `null`. */
  previewUrl: string | null;
  onFileSelected: (file: File) => void;
  onRemove: () => void;
  /** Fotograf henuz gonderilemez (izin bekleniyor): gonder dugmesi pasif gorunur. */
  submitDisabled?: boolean;
}

export function ChatComposer({
  draft,
  onDraftChange,
  onSubmit,
  onKeyDown,
  locked,
  busy = false,
  attachment,
  inputRef,
  placeholder = CHAT_COPY.composerPlaceholder,
}: {
  draft: string;
  onDraftChange?: (value: string) => void;
  onSubmit?: (event: FormEvent) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  /** Girdi ve gonder dugmesi kapali (cevap bekleniyor / sohbet hazir degil). */
  locked: boolean;
  busy?: boolean;
  /** Verilmezse (bayrak kapali, `/sohbet/yeni` kabugu) "+" hic gorunmez. */
  attachment?: ChatComposerAttachment;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  placeholder?: string;
}) {
  const hasImage = Boolean(attachment?.previewUrl);
  return (
    <form className={styles.composer} onSubmit={onSubmit}>
      {attachment ? (
        <PhotoUploadButton
          iconOnly
          icon={<PlusIcon />}
          label={hasImage ? CHAT_COPY.attachReplaceLabel : CHAT_COPY.attachLabel}
          onFileSelected={attachment.onFileSelected}
          disabled={locked}
          variant="ghost"
          className={styles.attach}
        />
      ) : null}
      {attachment?.previewUrl ? (
        <div className={styles.attachmentPreview}>
          {/* biome-ignore lint/performance/noImgElement: yerel blob onizlemesi; next/image uygun degil. */}
          <img
            className={styles.attachmentPreviewImage}
            src={attachment.previewUrl}
            alt={CHAT_COPY.attachPreviewAlt}
          />
          <button
            type="button"
            className={styles.attachmentPreviewRemove}
            aria-label={CHAT_COPY.attachRemoveLabel}
            disabled={locked}
            onClick={attachment.onRemove}
          >
            <CloseIcon />
          </button>
        </div>
      ) : null}
      <label className={styles.composerLabel}>
        <VisuallyHidden as="span">{CHAT_COPY.composerLabel}</VisuallyHidden>
        <textarea
          ref={inputRef}
          className={styles.composerInput}
          rows={1}
          value={draft}
          maxLength={CHAT_MESSAGE_MAX}
          placeholder={placeholder}
          disabled={locked}
          enterKeyHint="send"
          onChange={(event) => onDraftChange?.(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </label>
      <Button
        type="submit"
        variant="accent"
        className={styles.send}
        aria-label={busy ? CHAT_COPY.sending : CHAT_COPY.sendLabel}
        disabled={
          locked || attachment?.submitDisabled === true || (draft.trim() === "" && !hasImage)
        }
      >
        <ArrowUpIcon />
      </Button>
    </form>
  );
}
