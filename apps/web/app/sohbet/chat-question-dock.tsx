"use client";

import type { ClarifyQuestion } from "@arilla/core";
import { Button, ChevronDownIcon, PencilIcon } from "@arilla/ui";
import { type KeyboardEvent, type MouseEvent, type ReactNode, useId } from "react";
import { CHAT_COPY } from "./chat-copy.ts";
import { AfterReveal } from "./chat-markdown.tsx";
import styles from "./chat-question-dock.module.css";

/** Düğmeye dokunmak mesaj kutusunun odağını (ve açık klavyeyi) kapatmasın: tık kaymaz. */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

/**
 * Netleştirme paneli (karar 0300): mobilde composer'ın hemen üstünde, geniş ekranda bekleyen mesajın
 * altında AYNI bileşen (tek görsel, tek etkileşim). Yalnız sunumdur;
 * netleştirme kararından ve `CHAT_CLARIFY_V2` bayrağından bağımsız, sorunun alanlarından çizilir.
 * Serbest cevap mesaj kutusundan yazılır ("Başka bir şey" oraya odaklar). Küçültülse de
 * cevaplama (mesaj kutusu), yeniden açma ve atlama erişilebilir kalır.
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
  onOther,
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
  onOther: () => void;
  onSkip: () => void;
}) {
  const titleId = useId();
  const listId = useId();
  const multi = question.mode === "multi";
  const options = question.mode === "open" ? [] : question.options;

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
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
          {question.allowCustomAnswer || options.length === 0 ? (
            <button type="button" className={styles.other} disabled={disabled} onClick={onOther}>
              <PencilIcon size={15} />
              {CHAT_COPY.otherLabel}
            </button>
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
