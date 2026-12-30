"use client";

import type { SessionConfirmation } from "@arilla/core";
import { Button, PasswordInput } from "@arilla/ui";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import account from "../account.module.css";
import { IconTile, Section } from "../account-ui.tsx";
import { logoutAllDevicesAction } from "../actions.ts";
import { ConfirmDialog, DialogError, DialogText } from "../confirm-dialog-client.tsx";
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

type Target = { trigger: HTMLElement } & (
  | { kind: "one"; row: SessionRow }
  | { kind: "others"; count: number }
  | { kind: "all"; count: number }
);

const RELOGIN_HREF = "/giris?next=%2Fhesap%2Foturumlar";

const DIALOG_COPY = {
  one: { title: "Bu oturum sonlandırılsın mı?", confirm: "Oturumu sonlandır" },
  others: { title: "Diğer tüm cihazlardan çıkış yapılsın mı?", confirm: "Diğerlerinden çıkış yap" },
  all: { title: "Tüm oturumlar sonlandırılsın mı?", confirm: "Bu cihaz dahil çıkış yap" },
} as const;

function effectText(target: Target) {
  if (target.kind === "one") {
    return "O cihazda hesabından çıkış yapılır. Diğer oturumların ve şu an kullandığın oturum açık kalır.";
  }
  if (target.kind === "others") {
    return `Diğer ${target.count} oturum sonlandırılır ve o cihazlarda hesabından çıkış yapılır. Şu an kullandığın oturum açık kalır.`;
  }
  return `Açık ${target.count} oturumun tamamı sonlandırılır; şu an kullandığın cihaz da dahil her yerden çıkış yapılır. Devam etmek için yeniden giriş yapman gerekir.`;
}

/** Zaman bilgisi: mobilde iki sütunlu küçük liste, genişte tek satır. */
function Times({ lastUsed, signedIn }: { lastUsed: string; signedIn: string }) {
  return (
    <dl className={styles.times}>
      <div>
        <dt>Son etkinlik</dt> <dd>{lastUsed}</dd>
      </div>
      <div>
        <dt>Giriş</dt> <dd>{signedIn}</dd>
      </div>
    </dl>
  );
}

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
  const noticeRef = useRef<HTMLParagraphElement>(null);

  function open(next: Target) {
    setNotice(null);
    setTarget(next);
  }

  return (
    <>
      <p
        ref={noticeRef}
        tabIndex={-1}
        className={notice ? styles.notice : styles.noticeEmpty}
        role="status"
      >
        {notice}
      </p>
      <Section id="oturum-mevcut" title="Mevcut oturum">
        <ul className={`${account.panel} ${styles.currentPanel}`}>
          {current.map((row) => (
            <li key={row.ref} className={styles.session}>
              <span className={styles.icon}>
                <IconTile name={row.icon} highlight />
              </span>
              <h3 className={styles.sessionName}>{row.name}</h3>
              <Times lastUsed="şu an" signedIn={row.signedIn} />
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
              aria-haspopup="dialog"
              onClick={(event) =>
                open({ kind: "others", count: others.length, trigger: event.currentTarget })
              }
            >
              Diğer tüm cihazlardan çıkış yap
            </Button>
          ) : null
        }
      >
        {hasOthers ? (
          <ul className={account.panel}>
            {others.map((row) => (
              <li key={row.ref} className={styles.session}>
                <span className={styles.icon}>
                  <IconTile name={row.icon} />
                </span>
                <h3 className={styles.sessionName}>{row.name}</h3>
                <Times lastUsed={row.lastUsed} signedIn={row.signedIn} />
                <Button
                  type="button"
                  variant="secondary"
                  shape="pill"
                  className={`${account.compactButton} ${styles.revoke}`}
                  aria-label={`Sonlandır: ${row.name}, son etkinlik ${row.lastUsed}`}
                  aria-haspopup="dialog"
                  onClick={(event) => open({ kind: "one", row, trigger: event.currentTarget })}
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
              aria-haspopup="dialog"
              onClick={(event) =>
                open({ kind: "all", count: sessions.length, trigger: event.currentTarget })
              }
            >
              Tüm oturumları sonlandır
            </Button>
          </div>
        </div>
      </Section>
      {target ? (
        <SessionConfirm
          target={target}
          confirmation={confirmation}
          onClose={() => setTarget(null)}
          onDone={(message) => {
            setTarget(null);
            setNotice(message);
            // Tetikleyen düğme listeden kalkar; odak sonucu okuyan satıra gider.
            requestAnimationFrame(() => noticeRef.current?.focus());
          }}
        />
      ) : null}
    </>
  );
}

function SessionConfirm({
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
  const form = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const copy = DIALOG_COPY[target.kind];
  // Sayfa açıkken 1 saatlik pencere dolabilir: sunucu reddederse yenilenen değer gelir.
  const relogin = confirmation === "reauth";

  async function submit() {
    const value = form.current ? new FormData(form.current).get("password") : null;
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
    <ConfirmDialog
      title={copy.title}
      busy={pending}
      returnFocusTo={target.trigger}
      formRef={form}
      onClose={onClose}
      onSubmit={submit}
      fields={
        <>
          {confirmation === "password" ? (
            <PasswordInput
              label="Devam etmek için mevcut şifreni gir"
              name="password"
              autoComplete="current-password"
              required
              showLabel="Şifreyi göster"
              hideLabel="Şifreyi gizle"
              data-autofocus
            />
          ) : null}
          {error && !(relogin && error === "reauth") ? (
            <DialogError>{ERROR_COPY[error]}</DialogError>
          ) : null}
        </>
      }
      actions={
        <>
          <Button
            type="button"
            variant="secondary"
            shape="pill"
            disabled={pending}
            onClick={onClose}
            data-autofocus={confirmation === "password" ? undefined : true}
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
        </>
      }
    >
      {target.kind === "one" ? (
        <div className={styles.device}>
          <span className={styles.icon}>
            <IconTile name={target.row.icon} />
          </span>
          <p className={styles.sessionName}>{target.row.name}</p>
          <Times lastUsed={target.row.lastUsed} signedIn={target.row.signedIn} />
        </div>
      ) : null}
      <DialogText>{effectText(target)}</DialogText>
      {relogin ? (
        <DialogText>
          {ERROR_COPY.reauth} Yeniden girişten sonra bu cihazın eski oturumu da listede görünebilir.
        </DialogText>
      ) : null}
    </ConfirmDialog>
  );
}
