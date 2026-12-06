"use client";

import { HeaderCircleButton, ShareIcon } from "@arilla/ui";
import { useEffect, useId, useRef, useState } from "react";
import { canonicalShareUrl, shareLink } from "../lib/share-link.ts";
import { createChatShareAction, revokeChatShareAction } from "./actions.ts";
import styles from "./chat-share-button.module.css";
import { CHAT_SHARE_COPY as COPY } from "./share-copy.ts";

type State =
  | { kind: "idle" }
  | { kind: "working" }
  | { kind: "done"; url: string; message: string; manual: boolean }
  | { kind: "revoked" }
  | { kind: "error"; message: string };

/**
 * Sohbet basligindaki "Paylas" dugmesi (karar 0256): sunucuda baglanti uretir ya da mevcut
 * baglantiyi alir, Web Share / panoya verir ve kisa bir karta "baglantiyi bilen herkes gorur"
 * notu ile "Paylasimi kapat" koyar. Analitik olayi gondermez.
 */
export function ChatShareButton({
  conversationId,
  title,
}: {
  conversationId: string;
  title: string;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const rootRef = useRef<HTMLDivElement>(null);
  const fieldId = useId();

  useEffect(() => {
    if (state.kind === "idle" || state.kind === "working") return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setState({ kind: "idle" });
    }
    function onPointer(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setState({ kind: "idle" });
      }
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [state.kind]);

  async function onShare() {
    if (state.kind === "working") return;
    setState({ kind: "working" });
    let result: Awaited<ReturnType<typeof createChatShareAction>>;
    try {
      result = await createChatShareAction(conversationId);
    } catch {
      setState({ kind: "error", message: COPY.unavailable });
      return;
    }
    if (result.status !== "ok") {
      setState({
        kind: "error",
        message:
          result.status === "rate_limited"
            ? COPY.rateLimited
            : result.status === "not_found"
              ? COPY.noMessages
              : COPY.unavailable,
      });
      return;
    }
    const url = canonicalShareUrl(result.path, window.location.origin);
    if (!url) {
      setState({ kind: "error", message: COPY.unavailable });
      return;
    }
    const outcome = await shareLink(navigator, { url, title });
    if (outcome === "cancelled") {
      // Baglanti olustu; kullanici vazgecti: kart acik kalir ki kapatabilsin.
      setState({ kind: "done", url, message: "", manual: false });
      return;
    }
    setState({
      kind: "done",
      url,
      manual: outcome === "failed",
      message:
        outcome === "failed" ? COPY.failed : outcome === "copied" ? COPY.copied : COPY.shared,
    });
  }

  async function onRevoke() {
    try {
      const result = await revokeChatShareAction(conversationId);
      setState(
        result.status === "revoked"
          ? { kind: "revoked" }
          : { kind: "error", message: COPY.unavailable },
      );
    } catch {
      setState({ kind: "error", message: COPY.unavailable });
    }
  }

  const open = state.kind !== "idle";

  return (
    <div className={styles.root} ref={rootRef}>
      <HeaderCircleButton
        aria-label={COPY.actionLabel}
        aria-busy={state.kind === "working" || undefined}
        aria-expanded={open && state.kind !== "working"}
        onClick={onShare}
      >
        <ShareIcon />
      </HeaderCircleButton>
      {open && state.kind !== "working" ? (
        <div className={styles.card} role="status">
          {state.kind === "done" ? (
            <>
              {state.message ? <p className={styles.message}>{state.message}</p> : null}
              {state.manual ? (
                <>
                  <label htmlFor={fieldId} className={styles.fieldLabel}>
                    {COPY.fieldLabel}
                  </label>
                  <input
                    id={fieldId}
                    className={styles.field}
                    type="text"
                    readOnly
                    value={state.url}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                </>
              ) : null}
              <p className={styles.note}>{COPY.notice}</p>
              <div className={styles.actions}>
                <button type="button" className={styles.textButton} onClick={onRevoke}>
                  {COPY.revoke}
                </button>
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={() => setState({ kind: "idle" })}
                >
                  {COPY.close}
                </button>
              </div>
            </>
          ) : state.kind === "revoked" ? (
            <p className={styles.message}>{COPY.revoked}</p>
          ) : (
            <p className={styles.message}>{state.kind === "error" ? state.message : ""}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
