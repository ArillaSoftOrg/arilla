"use client";

import { Button, PasswordInput } from "@arilla/ui";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import {
  CREDENTIAL_COPY as COPY,
  credentialErrorText,
  PASSWORD_FIELD_ERRORS,
} from "../../giris/credential-copy.ts";
import { NewPasswordFields } from "../../giris/new-password-fields.tsx";
import { useFormResultFocus } from "../../lib/form-result-focus.ts";
import { changePasswordAction, requestPasswordSetupAction } from "./actions.ts";
import styles from "./page.module.css";

function Submit({ label, pending }: { label: string; pending: string }) {
  const status = useFormStatus();
  return (
    <Button
      shape="pill"
      type="submit"
      variant="accent"
      disabled={status.pending}
      aria-busy={status.pending}
    >
      {status.pending ? pending : label}
    </Button>
  );
}

export function ChangePasswordForm() {
  const [state, action] = useActionState(changePasswordAction, { status: "idle" });
  const error = state.status === "error" ? state : undefined;
  const fieldError = error && PASSWORD_FIELD_ERRORS.has(error.code) ? error.code : undefined;
  const formRef = useFormResultFocus<HTMLFormElement>(state);

  return (
    <form ref={formRef} action={action} className={styles.form}>
      {state.status === "changed" ? (
        <p role="status" className={styles.notice} data-form-result="" tabIndex={-1}>
          {COPY.changeDone}
        </p>
      ) : null}
      {error && !fieldError && error.code !== "wrong_current" ? (
        <p role="alert" className={styles.notice} data-form-result="" tabIndex={-1}>
          {credentialErrorText(error.code)}
        </p>
      ) : null}
      <PasswordInput
        label={COPY.currentPasswordLabel}
        name="current"
        autoComplete="current-password"
        required
        showLabel={COPY.showPassword}
        hideLabel={COPY.hidePassword}
        error={error?.code === "wrong_current" ? COPY.wrongCurrent : undefined}
      />
      <NewPasswordFields
        label={COPY.newPasswordLabel}
        confirmName="confirm"
        error={fieldError ? credentialErrorText(fieldError) : undefined}
      />
      <Submit label={COPY.changeSubmit} pending={COPY.changePending} />
    </form>
  );
}

export function SetupPasswordForm() {
  const [state, action] = useActionState(requestPasswordSetupAction, { status: "idle" });
  const formRef = useFormResultFocus<HTMLFormElement>(state);
  return (
    <form ref={formRef} action={action} className={styles.form}>
      {state.status === "sent" ? (
        <p role="status" className={styles.notice} data-form-result="" tabIndex={-1}>
          {COPY.setupDone}
        </p>
      ) : null}
      {state.status === "error" ? (
        <p role="alert" className={styles.notice} data-form-result="" tabIndex={-1}>
          {credentialErrorText(state.code)}
        </p>
      ) : null}
      <Submit label={COPY.setupSubmit} pending={COPY.setupPending} />
    </form>
  );
}
