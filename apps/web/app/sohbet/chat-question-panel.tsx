"use client";

import type { ClarifyQuestion } from "@arilla/core";
import { Button, VisuallyHidden } from "@arilla/ui";
import { type FormEvent, type KeyboardEvent, useId, useRef, useState } from "react";
import { CHAT_COPY } from "./chat-copy.ts";
import styles from "./chat-question-panel.module.css";

/**
 * Kompakt soru paneli (karar 0283, `CHAT_CLARIFY_V2`): numaralı seçenekler (başlık + isteğe bağlı
 * tek satır açıklama), çoklu seçim, satır içi serbest cevap ve atlama. Seçeneksiz (`open`) soru
 * yalnız giriş alanı gösterir. Kategoriye özel hiçbir şey yoktur; her şey sorudan gelir.
 */
export interface ChatQuestionPanelProps {
  question: ClarifyQuestion;
  /** Soru metni son mesajda yazılı: başlık yalnız ekran okuyucuya kalır. */
  titleRepeats: boolean;
  disabled: boolean;
  maxLength: number;
  onAnswer: (values: string[]) => void;
  onCustom: (text: string) => void;
  onSkip: () => void;
}

export function ChatQuestionPanel({
  question,
  titleRepeats,
  disabled,
  maxLength,
  onAnswer,
  onCustom,
  onSkip,
}: ChatQuestionPanelProps) {
  const titleId = useId();
  const customRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [custom, setCustom] = useState("");
  const multi = question.mode === "multi";
  const open = question.mode === "open" || question.options.length === 0;

  function toggle(value: string) {
    const option = question.options.find((o) => o.value === value);
    if (!option) return;
    if (!multi) {
      onAnswer([value]);
      return;
    }
    setSelected((current) => {
      // "Fark etmez" ile diğer seçenekler birbirini dışlar.
      if (option.any) return current.includes(value) ? [] : [value];
      const withoutAny = current.filter((v) => !question.options.find((o) => o.value === v)?.any);
      return withoutAny.includes(value)
        ? withoutAny.filter((v) => v !== value)
        : [...withoutAny, value];
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (disabled || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target instanceof HTMLInputElement) return;
    const index = Number(event.key) - 1;
    const option = Number.isInteger(index) ? question.options[index] : undefined;
    if (option) {
      event.preventDefault();
      toggle(option.value);
    }
  }

  function submitCustom(event: FormEvent) {
    event.preventDefault();
    const text = custom.trim();
    if (text && !disabled) onCustom(text);
  }

  return (
    <section
      className={styles.panel}
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      data-mode={open ? "open" : multi ? "multi" : "single"}
    >
      {titleRepeats ? (
        <VisuallyHidden as="h2" id={titleId}>
          {question.title}
        </VisuallyHidden>
      ) : (
        <h2 id={titleId} className={styles.title}>
          {question.title}
        </h2>
      )}
      {multi ? <p className={styles.hint}>{CHAT_COPY.panelMultiHint}</p> : null}

      {open ? null : (
        <ul className={styles.options}>
          {question.options.map((option, index) => {
            const checked = selected.includes(option.value);
            return (
              <li key={option.value}>
                <button
                  type="button"
                  className={styles.option}
                  disabled={disabled}
                  {...(multi ? { role: "checkbox", "aria-checked": checked } : {})}
                  data-selected={checked ? "true" : undefined}
                  onClick={() => toggle(option.value)}
                >
                  <span className={styles.marker} aria-hidden="true">
                    {multi ? (checked ? "✓" : "") : index + 1}
                  </span>
                  <span className={styles.optionText}>
                    <span className={styles.optionLabel}>{option.label}</span>
                    {option.description ? (
                      <span className={styles.optionDescription}>{option.description}</span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {question.allowCustomAnswer || open ? (
        <form className={styles.custom} onSubmit={submitCustom}>
          <label className={styles.customLabel}>
            <VisuallyHidden as="span">{CHAT_COPY.otherInputLabel}</VisuallyHidden>
            <input
              data-clarity-mask="True"
              ref={customRef}
              className={styles.customInput}
              type="text"
              value={custom}
              maxLength={maxLength}
              placeholder={open ? CHAT_COPY.otherPlaceholder : CHAT_COPY.panelOtherPlaceholder}
              autoComplete="off"
              enterKeyHint="send"
              disabled={disabled}
              onChange={(event) => setCustom(event.target.value)}
            />
          </label>
          {custom.trim() !== "" ? (
            <Button type="submit" variant="accent" disabled={disabled}>
              {CHAT_COPY.otherSubmit}
            </Button>
          ) : null}
        </form>
      ) : null}

      <div className={styles.actions}>
        {multi ? (
          <Button
            type="button"
            variant="accent"
            disabled={disabled || selected.length === 0}
            onClick={() => onAnswer(selected)}
          >
            {CHAT_COPY.panelContinue}
          </Button>
        ) : null}
        {question.skippable ? (
          <button type="button" className={styles.skip} disabled={disabled} onClick={onSkip}>
            {CHAT_COPY.skipLabel}
          </button>
        ) : null}
      </div>
    </section>
  );
}
