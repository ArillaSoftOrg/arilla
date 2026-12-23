"use client";

import { CopyIcon } from "@arilla/ui";
import { useState } from "react";
import { CHAT_COPY } from "./chat-copy.ts";
import styles from "./sohbet.module.css";

/**
 * Tamamlanmış asistan metnini panoya kopyalar (karar 0300; yalnız mobil). Yalnız ekranda görünen
 * metin alınır (`[data-copy-source]`): ham veri, istem ya da kimlik yoktur; olay gönderilmez.
 */
export function ChatCopyButton() {
  const [status, setStatus] = useState<string>("");
  async function copy(button: HTMLButtonElement) {
    const message = button.closest("[data-message]");
    const text = [...(message?.querySelectorAll<HTMLElement>("[data-copy-source]") ?? [])]
      .map((element) => element.innerText.trim())
      .filter(Boolean)
      .join("\n\n");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setStatus(CHAT_COPY.copyDone);
    } catch {
      setStatus(CHAT_COPY.copyFailed);
    }
    window.setTimeout(() => setStatus(""), 2500);
  }
  return (
    <span className={styles.copy}>
      <button
        type="button"
        className={styles.thumb}
        aria-label={CHAT_COPY.copyLabel}
        onClick={(event) => void copy(event.currentTarget)}
      >
        <CopyIcon />
      </button>
      <span className={styles.copyStatus} role="status">
        {status}
      </span>
    </span>
  );
}
