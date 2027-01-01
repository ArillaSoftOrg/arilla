"use client";

import {
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  useId,
  useState,
} from "react";
import styles from "./Input.module.css";
import { CapsLockIcon, EyeIcon, EyeOffIcon } from "./icons.tsx";
import { joinClassNames } from "./layout.ts";

export interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
  error?: string;
  hint?: string;
  /** Verilirse gorunurluk disaridan yonetilir (olusturulan sifreyi gostermek icin). */
  visible?: boolean;
  onVisibleChange?: (visible: boolean) => void;
  showLabel?: string;
  hideLabel?: string;
}

/**
 * `Input` ile ayni gorunum ve ipucu ve hata metinleri; sifre alani + goster/gizle dugmesi.
 * Varsayilan GIZLI. Dugme `type="button"` (formu gondermez), klavyeyle odaklanir,
 * `aria-pressed` ve degisen `aria-label` ile durumunu ekran okuyucuya soyler.
 * Dugme alanin icinde olsa da sirada girdiden sonra gelir; `autoComplete` ve
 * `name` cagirandan aynen girdiye gecer (parola yoneticileri etkilenmez).
 */
export function PasswordInput({
  label,
  error,
  hint,
  className,
  id,
  visible,
  onVisibleChange,
  showLabel = "Şifreyi göster",
  hideLabel = "Şifreyi gizle",
  "aria-describedby": describedBy,
  onKeyDown,
  onKeyUp,
  onMouseDown,
  onBlur,
  ...rest
}: PasswordInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [innerVisible, setInnerVisible] = useState(false);
  const shown = visible ?? innerVisible;
  const [capsLock, setCapsLock] = useState(false);
  // Tarayici durumu yalniz bir tus ya da isaretci olayinda bildirir. Otomatik doldurma
  // `getModifierState` tasimayan olay gonderebilir.
  const readCapsLock = (event: KeyboardEvent | MouseEvent) => {
    if (typeof event.getModifierState === "function") {
      setCapsLock(event.getModifierState("CapsLock"));
    }
  };
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedByIds = [describedBy, hintId, errorId].filter(Boolean).join(" ") || undefined;

  const toggle = () => {
    const next = !shown;
    if (visible === undefined) setInnerVisible(next);
    onVisibleChange?.(next);
  };

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={inputId}>
        {label}
      </label>
      <div className={styles.passwordWrap}>
        <input
          {...rest}
          id={inputId}
          type={shown ? "text" : "password"}
          data-control=""
          className={joinClassNames(
            styles.passwordInput,
            capsLock && styles.withCapsLock,
            className,
          )}
          onKeyDown={(event) => {
            readCapsLock(event);
            onKeyDown?.(event);
          }}
          onKeyUp={(event) => {
            readCapsLock(event);
            onKeyUp?.(event);
          }}
          onMouseDown={(event) => {
            readCapsLock(event);
            onMouseDown?.(event);
          }}
          onBlur={(event) => {
            setCapsLock(false);
            onBlur?.(event);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedByIds}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        {capsLock ? (
          <span className={styles.capsLock} title="Caps Lock açık">
            <CapsLockIcon />
          </span>
        ) : null}
        <button
          type="button"
          className={styles.passwordToggle}
          onClick={toggle}
          aria-pressed={shown}
          aria-controls={inputId}
          aria-label={shown ? hideLabel : showLabel}
        >
          {shown ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>
      <span role="status" className={styles.srOnly}>
        {capsLock ? "Caps Lock açık" : ""}
      </span>
      {hint ? (
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={errorId} className={styles.errorText}>
          {error}
        </span>
      ) : null}
    </div>
  );
}
