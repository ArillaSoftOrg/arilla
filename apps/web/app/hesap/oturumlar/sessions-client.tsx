"use client";

import type { SessionConfirmation } from "@arilla/core";
import { Button, PasswordInput } from "@arilla/ui";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { logoutAllDevicesAction } from "../actions.ts";
import { revokeOtherSessionsAction, revokeSessionAction } from "./actions.ts";
import styles from "./page.module.css";
import type { SessionActionResult } from "./result.ts";

export interface SessionRow {
  ref: string;
  current: boolean;
  name: string;
  lastUsed: string;
  signedIn: string;
}

type Target = { kind: "one"; row: SessionRow } | { kind: "others" } | { kind: "all" };

const RELOGIN_HREF = "/giris?next=%2Fhesap%2Foturumlar";

const DIALOG_COPY = {
  one: {
    title: "Bu oturum sonlandırılsın mı?",
    body: "O cihazda hesabından çıkış yapılır.",
    confirm: "Oturumu sonlandır",
  },
  others: {
    title: "Diğer tüm cihazlardan çıkış yapılsın mı?",
    body: "Bu cihaz açık kalır; diğer bütün oturumlar sonlandırılır.",
    confirm: "Diğerlerinden çıkış yap",
  },
  all: {
    title: "Tüm oturumlar sonlandırılsın mı?",
    body: "Bu cihaz da dahil her yerden çıkış yapılır. Devam etmek için yeniden giriş yapman gerekir.",
    confirm: "Bu cihaz dahil çıkış yap",
  },
} as const;

const ERROR_COPY = {
  wrong_password: "Şifre hatalı.",
  rate_limited: "Çok fazla deneme yaptın. 15 dakika sonra tekrar dene.",
  reauth: "Güvenliğin için yeniden giriş yapman gerekiyor.",
  failed: "İşlem tamamlanamadı. Biraz sonra tekrar dene.",
} as const;

function successText(result: Extract<SessionActionResult, { status: "revoked" | "gone" }>) {
  if (result.status === "gone") return "Bu oturum zaten kapanmış.";
  return result.count === 0
    ? "Sonlandırılacak başka oturum yoktu."
    : `${result.count} oturum sonlandırıldı.`;
}

export function SessionsClient({
  sessions,
  confirmation,
}: {
  sessions: SessionRow[];
  confirmation: SessionConfirmation;
}) {
  const [target, setTarget] = useState<Target | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const hasOthers = sessions.some((row) => !row.current);

  function open(next: Target) {
    setNotice(null);
    setTarget(next);
  }

  return (
    <>
      <p className={notice ? styles.notice : styles.noticeEmpty} role="status">
        {notice}
      </p>
      <ul className={styles.list}>
        {sessions.map((row) => (
          <li key={row.ref} className={styles.item}>
            <div className={styles.details}>
              <h2 className={styles.name}>
                {row.name}
                {row.current ? <span className={styles.badge}>Bu cihaz</span> : null}
              </h2>
              <p className={styles.meta}>Son etkinlik: {row.current ? "şu an" : row.lastUsed}</p>
              <p className={styles.meta}>Giriş: {row.signedIn}</p>
            </div>
            {row.current ? null : (
              <Button
                type="button"
                variant="secondary"
                shape="pill"
                aria-label={`Sonlandır: ${row.name}, son etkinlik ${row.lastUsed}`}
                onClick={() => open({ kind: "one", row })}
              >
                Sonlandır
              </Button>
            )}
          </li>
        ))}
      </ul>
      {hasOthers ? null : <p className={styles.text}>Başka açık oturumun yok.</p>}
      <div className={styles.bulk}>
        {hasOthers ? (
          <Button
            type="button"
            variant="secondary"
            shape="pill"
            onClick={() => open({ kind: "others" })}
          >
            Diğer tüm cihazlardan çıkış yap
          </Button>
        ) : null}
        <Button
          type="button"
          variant="secondary"
          shape="pill"
          onClick={() => open({ kind: "all" })}
        >
          Tüm oturumları sonlandır
        </Button>
        <p className={styles.meta}>Tüm oturumları sonlandırırsan bu cihazdan da çıkarsın.</p>
      </div>
      {target ? (
        <ConfirmDialog
          target={target}
          confirmation={confirmation}
          onClose={() => setTarget(null)}
          onDone={(message) => {
            setTarget(null);
            setNotice(message);
          }}
        />
      ) : null}
    </>
  );
}

function ConfirmDialog({
  target,
  confirmation,
  onClose,
  onDone,
}: {
  target: Target;
  confirmation: SessionConfirmation;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<keyof typeof ERROR_COPY | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const titleId = useId();
  const textId = useId();
  const copy = DIALOG_COPY[target.kind];
  // Sayfa açıkken 1 saatlik pencere dolabilir: sunucu reddederse yenilenen değer gelir.
  const relogin = confirmation === "reauth";

  useEffect(() => {
    const previous = document.activeElement;
    if (!ref.current?.open) ref.current?.showModal();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const value = new FormData(event.currentTarget).get("password");
    const password = typeof value === "string" ? value : undefined;
    setPending(true);
    setError(null);
    let result: SessionActionResult;
    try {
      result =
        target.kind === "one"
          ? await revokeSessionAction(target.row.ref, password)
          : target.kind === "others"
            ? await revokeOtherSessionsAction(password)
            : await logoutAllDevicesAction(password);
    } catch (failure) {
      // Yönlendirme de hata olarak gelir; onu yutma.
      unstable_rethrow(failure);
      result = { status: "failed" };
    }
    setPending(false);
    if (result.status === "revoked" || result.status === "gone") {
      onDone(successText(result));
      return;
    }
    if (result.status === "reauth") router.refresh();
    setError(result.status);
  }

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={textId}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
    >
      <form onSubmit={submit} className={styles.form}>
        <h2 id={titleId} className={styles.dialogTitle}>
          {copy.title}
        </h2>
        <div id={textId} className={styles.form}>
          {target.kind === "one" ? <p className={styles.name}>{target.row.name}</p> : null}
          <p className={styles.text}>{copy.body}</p>
          {relogin ? (
            <p className={styles.text}>
              {ERROR_COPY.reauth} Yeniden girişten sonra bu cihazın eski oturumu da listede
              görünebilir.
            </p>
          ) : null}
        </div>
        {confirmation === "password" ? (
          <PasswordInput
            label="Devam etmek için mevcut şifreni gir"
            name="password"
            autoComplete="current-password"
            required
            showLabel="Şifreyi göster"
            hideLabel="Şifreyi gizle"
          />
        ) : null}
        {error && !(relogin && error === "reauth") ? (
          <p className={styles.error} role="alert">
            {ERROR_COPY[error]}
          </p>
        ) : null}
        <div className={styles.actions}>
          <Button
            type="button"
            variant="secondary"
            shape="pill"
            disabled={pending}
            onClick={onClose}
          >
            Vazgeç
          </Button>
          {relogin ? (
            <Link href={RELOGIN_HREF} className={styles.relogin}>
              Yeniden giriş yap
            </Link>
          ) : (
            <Button type="submit" variant="primary" shape="pill" disabled={pending}>
              {pending ? "Sonlandırılıyor" : copy.confirm}
            </Button>
          )}
        </div>
      </form>
    </dialog>
  );
}
