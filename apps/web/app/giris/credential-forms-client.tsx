"use client";

import { Button, Input, PasswordInput } from "@arilla/ui";
import { type ReactNode, type Ref, useActionState } from "react";
import { useFormStatus } from "react-dom";
import { useFormResultFocus } from "../lib/form-result-focus.ts";
import {
  forgotPasswordAction,
  loginAction,
  registerAction,
  resendVerificationAction,
  resetPasswordAction,
} from "./credential-actions.ts";
import {
  CREDENTIAL_COPY as COPY,
  type CredentialErrorCode,
  credentialErrorText,
  PASSWORD_FIELD_ERRORS,
} from "./credential-copy.ts";
import type { CredentialFormState } from "./credential-errors.ts";
import { NewPasswordFields } from "./new-password-fields.tsx";
import styles from "./page.module.css";

const IDLE: CredentialFormState = { status: "idle" };

function SubmitButton({
  label,
  pending,
  variant = "accent",
}: {
  label: string;
  pending: string;
  /** `brand` yalniz giris ve hesap olusturma (karar 0376). */
  variant?: "accent" | "brand";
}) {
  const status = useFormStatus();
  return (
    <Button
      type="submit"
      variant={variant}
      size="lg"
      fullWidth
      disabled={status.pending}
      aria-busy={status.pending}
    >
      {status.pending ? pending : label}
    </Button>
  );
}

/** Bir alanın altında gösterilemeyen hatalar form başında uyarı olur (iki kez okunmasın). */
function FormNotice({ state }: { state: CredentialFormState }) {
  if (state.status !== "error" || PASSWORD_FIELD_ERRORS.has(state.code) || emailError(state)) {
    return null;
  }
  return (
    <p role="alert" className={styles.notice} data-form-result="" tabIndex={-1}>
      {credentialErrorText(state.code)}
    </p>
  );
}

function passwordError(state: CredentialFormState): string | undefined {
  return state.status === "error" && PASSWORD_FIELD_ERRORS.has(state.code)
    ? credentialErrorText(state.code)
    : undefined;
}

function emailError(state: CredentialFormState): string | undefined {
  return state.status === "error" && state.code === "invalid_email"
    ? credentialErrorText(state.code)
    : undefined;
}

function errorCode(state: CredentialFormState): CredentialErrorCode | undefined {
  return state.status === "error" ? state.code : undefined;
}

function SentPanel({
  title,
  body,
  email,
  children,
  ref,
}: {
  ref?: Ref<HTMLDivElement>;
  title: string;
  body: string;
  email: string;
  children?: ReactNode;
}) {
  return (
    <div ref={ref} className={styles.form} role="status" data-form-result="" tabIndex={-1}>
      <h2 className={styles.sentTitle}>{title}</h2>
      <p className={styles.sentBody}>
        <strong>{email}</strong>
      </p>
      <p className={styles.sentBody}>{body}</p>
      {children}
    </div>
  );
}

export function ResendVerificationForm({
  email,
  next,
  heading,
}: {
  email?: string;
  next: string;
  heading?: boolean;
}) {
  const [state, action] = useActionState(resendVerificationAction, IDLE);
  const sentTo = state.status === "sent" ? state.email : undefined;
  const formRef = useFormResultFocus<HTMLFormElement>(state);
  return (
    <form ref={formRef} action={action} className={styles.form}>
      {heading ? <p className={styles.sentBody}>{COPY.resendHeading}</p> : null}
      <input type="hidden" name="next" value={next} />
      <Input
        data-clarity-mask="True"
        label={COPY.emailLabel}
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        defaultValue={state.status === "error" ? state.email : email}
        required
        error={emailError(state)}
      />
      <FormNotice state={state} />
      {sentTo ? (
        <p role="status" className={styles.notice} data-form-result="" tabIndex={-1}>
          {COPY.resentBody}
        </p>
      ) : null}
      <SubmitButton label={COPY.resendSubmit} pending={COPY.resendPending} />
    </form>
  );
}

export function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState(loginAction, IDLE);
  const formRef = useFormResultFocus<HTMLFormElement>(state);
  return (
    <form ref={formRef} action={action} className={styles.form}>
      <input type="hidden" name="next" value={next} />
      <FormNotice state={state} />
      <Input
        data-clarity-mask="True"
        label={COPY.emailLabel}
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        defaultValue={state.status === "error" ? state.email : undefined}
        required
        error={emailError(state)}
      />
      <PasswordInput
        label={COPY.passwordLabel}
        name="password"
        autoComplete="current-password"
        required
        showLabel={COPY.showPassword}
        hideLabel={COPY.hidePassword}
      />
      <SubmitButton label={COPY.loginSubmit} pending={COPY.loginPending} variant="brand" />
    </form>
  );
}

export function RegisterForm({ next }: { next: string }) {
  const [state, action] = useActionState(registerAction, IDLE);
  const formRef = useFormResultFocus<HTMLFormElement>(state);
  const panelRef = useFormResultFocus<HTMLDivElement>(state);
  if (state.status === "sent") {
    return (
      <SentPanel
        ref={panelRef}
        title={COPY.checkEmailTitle}
        body={COPY.checkEmailBody}
        email={state.email}
      >
        <ResendVerificationForm email={state.email} next={next} heading />
      </SentPanel>
    );
  }
  return (
    <form ref={formRef} action={action} className={styles.form}>
      <input type="hidden" name="next" value={next} />
      <FormNotice state={state} />
      <Input
        data-clarity-mask="True"
        label={COPY.emailLabel}
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        defaultValue={state.status === "error" ? state.email : undefined}
        required
        error={emailError(state)}
      />
      <NewPasswordFields label={COPY.passwordLabel} error={passwordError(state)} />
      <SubmitButton label={COPY.registerSubmit} pending={COPY.registerPending} variant="brand" />
    </form>
  );
}

export function ForgotPasswordForm({ next = "/" }: { next?: string }) {
  const [state, action] = useActionState(forgotPasswordAction, IDLE);
  const formRef = useFormResultFocus<HTMLFormElement>(state);
  const panelRef = useFormResultFocus<HTMLDivElement>(state);
  if (state.status === "sent") {
    return (
      <SentPanel
        ref={panelRef}
        title={COPY.forgotSentTitle}
        body={COPY.forgotSentBody}
        email={state.email}
      />
    );
  }
  return (
    <form ref={formRef} action={action} className={styles.form}>
      <input type="hidden" name="next" value={next} />
      <FormNotice state={state} />
      <Input
        data-clarity-mask="True"
        label={COPY.emailLabel}
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        defaultValue={state.status === "error" ? state.email : undefined}
        required
        error={emailError(state)}
      />
      <SubmitButton label={COPY.forgotSubmit} pending={COPY.forgotPending} />
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordAction, IDLE);
  const code = errorCode(state);
  const formRef = useFormResultFocus<HTMLFormElement>(state);
  return (
    <form ref={formRef} action={action} className={styles.form}>
      <input type="hidden" name="token" value={token} />
      <FormNotice state={state} />
      {code === "token_expired" || code === "token_used" ? (
        <a className={styles.legal} href="/giris/sifre-unuttum">
          {COPY.requestNewLink}
        </a>
      ) : null}
      <NewPasswordFields
        label={COPY.newPasswordLabel}
        confirmName="confirm"
        error={passwordError(state)}
      />
      <SubmitButton label={COPY.resetSubmit} pending={COPY.resetPending} />
    </form>
  );
}
