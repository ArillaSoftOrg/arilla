"use client";

import type { SessionConfirmation } from "@arilla/core";
import { Button, PasswordInput } from "@arilla/ui";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import account from "../account.module.css";
import { IconTile, Section } from "../account-ui.tsx";
import { logoutAllDevicesAction } from "../actions.ts";
import { revokeOtherSessionsAction, revokeSessionAction } from "./actions.ts";
import styles from "./page.module.css";
import type { SessionActionResult } from "./result.ts";

export interface SessionRow {
  ref: string;
  current: boolean;
  icon: "app" | "phone" | "laptop";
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
  const current = sessions.filter((row) => row.current);
  const others = sessions.filter((row) => !row.current);
  const hasOthers = others.length > 0;

  function open(next: Target) {
    setNotice(null);
    setTarget(next);
  }

  return (
    <>
      <p className={notice ? styles.notice : styles.noticeEmpty} role="status">
        {notice}
      </p>
      <Section id="oturum-mevcut" title="Mevcut oturum" hideTitle>
        <ul className={`${account.panel} ${styles.currentPanel}`}>
          {current.map((row) => (
            <li key={row.ref} className={account.row}>
              <IconTile name={row.icon} highlight />
              <div className={account.rowText}>
                <h3 className={account.rowTitle}>
                  {row.name}
                  <span className={styles.badge}>Mevcut oturum</span>
                </h3>
                <p className={account.rowMeta}>
                  <span className={styles.metaPart}>Son etkinlik: şu an</span>
                  <span className={styles.metaPart}>
                    Giriş: <span className={styles.date}>{row.signedIn}</span>
                  </span>
                </p>
              </div>
            </li>
          ))}
        </ul>
      </Section>
      <Section
        id="oturum-diger"
        title={hasOthers ? `Diğer oturumlar (${others.length})` : "Diğer oturumlar"}
        action={
          hasOthers ? (
            <Button
              type="button"
              variant="secondary"
              shape="pill"
              className={`${account.compactButton} ${styles.bulkOthers}`}
              onClick={() => open({ kind: "others" })}
            >
              Diğer tüm cihazlardan çıkış yap
            </Button>
          ) : null
        }
      >
        {hasOthers ? (
          <ul className={account.panel}>
            {others.map((row) => (
              <li key={row.ref} className={account.row}>
                <IconTile name={row.icon} />
                <div className={account.rowText}>
                  <h3 className={account.rowTitle}>{row.name}</h3>
                  <p className={account.rowMeta}>
                    <span className={styles.metaPart}>
                      Son etkinlik: <span className={styles.date}>{row.lastUsed}</span>
                    </span>
                    <span className={styles.metaPart}>
                      Giriş: <span className={styles.date}>{row.signedIn}</span>
                    </span>
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  shape="pill"
                  className={account.compactButton}
                  aria-label={`Sonlandır: ${row.name}, son etkinlik ${row.lastUsed}`}
                  onClick={() => open({ kind: "one", row })}
                >
                  Sonlandır
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.text}>Başka açık oturumun yok.</p>
        )}
      </Section>
      <Section id="oturum-tehlikeli" title="Tehlikeli işlemler" danger>
        <div className={`${account.panel} ${account.dangerPanel}`}>
          <div className={`${account.row} ${styles.dangerRow}`}>
            <IconTile name="out" />
            <div className={account.rowText}>
              <p className={account.rowTitle}>Her yerden çıkış yap</p>
              <p className={account.rowMeta}>
                Tüm oturumları sonlandırırsan bu cihazdan da çıkarsın.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              shape="pill"
              className={`${account.compactButton} ${account.dangerButton} ${styles.dangerAction}`}
              onClick={() => open({ kind: "all" })}
            >
              Tüm oturumları sonlandır
            </Button>
          </div>
        </div>
      </Section>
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
            <Button type="submit" variant="accent" shape="pill" disabled={pending}>
              {pending ? "Sonlandırılıyor" : copy.confirm}
            </Button>
          )}
        </div>
      </form>
    </dialog>
  );
}
