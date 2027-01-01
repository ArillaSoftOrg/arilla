"use client";

import type { ClarifyQuestion } from "@arilla/core";
import {
  ArrowUpIcon,
  Button,
  ChevronDownIcon,
  isSubmitKey,
  PencilIcon,
  resolveComposerSubmit,
} from "@arilla/ui";
import { type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode, useId } from "react";
import { CHAT_COPY } from "./chat-copy.ts";
import { AfterReveal } from "./chat-markdown.tsx";
import styles from "./chat-question-dock.module.css";
import { CHAT_MESSAGE_MAX } from "./chat-shell-parts.tsx";

/** Düğmeye dokunmak mesaj kutusunun odağını (ve açık klavyeyi) kapatmasın: tık kaymaz. */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

/**
 * Netleştirme paneli (karar 0300): mobilde composer'ın hemen üstünde, geniş ekranda bekleyen mesajın
 * altında AYNI bileşen (tek görsel, tek etkileşim). Yalnız sunumdur;
 * netleştirme kararından ve `CHAT_CLARIFY_V2` bayrağından bağımsız, sorunun alanlarından çizilir.
 * Serbest cevap kartın kendi giriş alanından yazılır ("Başka bir şey…" alanı açar ve odaklar, karar
 * 0412); taslak üst bileşende durur (gönderim sırasında kart kalkar, hata olursa metin kaybolmaz) ve
 * alt mesaj kutusunun taslağından bağımsızdır. Küçültülse de cevaplama, yeniden açma ve atlama
 * erişilebilir kalır.
 */
export function ChatQuestionDock({
  question,
  heading,
  variant = "dock",
  open,
  selected,
  disabled,
  onToggleOpen,
  onPick,
  onConfirm,
  custom,
  onCustomChange,
  onCustomSubmit,
  onSkip,
}: {
  question: ClarifyQuestion;
  heading: ReactNode;
  /** `dock`: mobilde mesaj kutusunun üstünde; `inline`: geniş ekranda bekleyen mesajın altında. */
  variant?: "dock" | "inline";
  open: boolean;
  selected: readonly string[];
  disabled: boolean;
  onToggleOpen: () => void;
  onPick: (value: string) => void;
  onConfirm: () => void;
  /** Kart içi serbest cevap taslağı; `null` = alan kapalı. */
  custom: string | null;
  onCustomChange: (value: string | null) => void;
  onCustomSubmit: (text: string) => void;
  onSkip: () => void;
}) {
  const titleId = useId();
  const listId = useId();
  const multi = question.mode === "multi";
  const options = question.mode === "open" ? [] : question.options;

  const customOpen = custom !== null;
  const canCustom = question.allowCustomAnswer || options.length === 0;

  function submitCustom(event?: FormEvent) {
    event?.preventDefault();
    if (custom === null) return;
    if (resolveComposerSubmit({ text: custom, hasImage: false, busy: disabled }) === "noop") return;
    onCustomSubmit(custom.trim());
  }

  function onCustomKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onCustomChange(null);
      return;
    }
    // Enter gönderir; IME birleştirmesini onaylayan Enter göndermez ve formu da tetiklemez.
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (
      isSubmitKey({
        key: event.key,
        shiftKey: event.shiftKey,
        isComposing: event.nativeEvent.isComposing,
        keyCode: event.keyCode,
      })
    ) {
      submitCustom();
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    // Giriş alanına yazılan rakam seçenek seçmesin.
    if (event.target instanceof HTMLInputElement) return;
    if (disabled || event.metaKey || event.ctrlKey || event.altKey) return;
    const option = options[Number(event.key) - 1];
    if (option) {
      event.preventDefault();
      onPick(option.value);
    }
  }

  return (
    <section
      className={styles.panel}
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      data-question-dock=""
      data-variant={variant}
      data-open={open ? "true" : "false"}
    >
      <div className={styles.header}>
        {/* `heading` okuma hızında yazılabilen bloktur; `h2` içine `div` konamaz. */}
        {/* biome-ignore lint/a11y/useSemanticElements: blok içerik taşıyan başlık. */}
        <div id={titleId} role="heading" aria-level={2} className={styles.title}>
          {heading}
        </div>
        {options.length > 0 ? (
          <button
            type="button"
            className={styles.chevron}
            aria-expanded={open}
            aria-controls={listId}
            aria-label={open ? CHAT_COPY.panelCollapse : CHAT_COPY.panelExpand}
            onMouseDown={keepFocus}
            onClick={onToggleOpen}
          >
            <ChevronDownIcon />
          </button>
        ) : null}
      </div>

      {/* Seçenekler ve alt satır, metin ile başlık yazıldıktan sonra gelir (karar 0348). */}
      <AfterReveal>
        {options.length > 0 ? (
          <div id={listId} className={styles.body} hidden={!open}>
            {multi ? <p className={styles.hint}>{CHAT_COPY.panelMultiHint}</p> : null}
            <ul className={styles.options}>
              {options.map((option, index) => {
                const checked = selected.includes(option.value);
                return (
                  <li key={option.value}>
                    <button
                      type="button"
                      className={styles.option}
                      disabled={disabled}
                      {...(multi ? { role: "checkbox", "aria-checked": checked } : {})}
                      onMouseDown={keepFocus}
                      onClick={() => onPick(option.value)}
                    >
                      <span className={styles.marker} aria-hidden="true">
                        {multi && checked ? "✓" : index + 1}
                      </span>
                      <span className={styles.text}>
                        <span className={styles.label}>{option.label}</span>
                        {option.description ? (
                          <span className={styles.description}>{option.description}</span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        <div className={styles.footer}>
          {canCustom && !customOpen ? (
            <button
              type="button"
              className={styles.other}
              disabled={disabled}
              aria-expanded={false}
              onClick={() => onCustomChange("")}
            >
              <PencilIcon size={15} />
              {CHAT_COPY.otherLabel}
            </button>
          ) : null}
          {canCustom && customOpen ? (
            <form className={styles.custom} onSubmit={submitCustom} data-custom-answer="">
              <input
                // biome-ignore lint/a11y/noAutofocus: kullanıcı "Başka bir şey…" dedi; klavye hemen açılır.
                autoFocus
                type="text"
                className={styles.customInput}
                value={custom}
                maxLength={CHAT_MESSAGE_MAX}
                placeholder={CHAT_COPY.customPlaceholder}
                aria-label={CHAT_COPY.customLabel}
                enterKeyHint="send"
                autoComplete="off"
                disabled={disabled}
                onChange={(event) => onCustomChange(event.target.value)}
                onKeyDown={onCustomKeyDown}
              />
              <Button
                type="submit"
                variant="accent"
                className={styles.customSend}
                aria-label={disabled ? CHAT_COPY.sending : CHAT_COPY.sendLabel}
                disabled={disabled || custom.trim() === ""}
                onMouseDown={keepFocus}
              >
                <ArrowUpIcon />
              </Button>
            </form>
          ) : null}
          <span className={styles.footerEnd}>
            {multi && selected.length > 0 ? (
              <Button
                type="button"
                variant="accent"
                className={styles.confirm}
                disabled={disabled}
                onClick={onConfirm}
              >
                {CHAT_COPY.panelContinue}
              </Button>
            ) : null}
            {question.skippable ? (
              <button
                type="button"
                className={styles.skip}
                disabled={disabled}
                onMouseDown={keepFocus}
                onClick={onSkip}
              >
                {CHAT_COPY.skipLabel}
              </button>
            ) : null}
          </span>
        </div>
      </AfterReveal>
    </section>
  );
}
