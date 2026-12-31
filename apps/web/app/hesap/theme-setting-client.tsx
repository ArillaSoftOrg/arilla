"use client";

import { useSyncExternalStore } from "react";
import { parseTheme, type Theme, themeCookieAssignment, themeCookieRemoval } from "../lib/theme.ts";
import styles from "./theme-setting.module.css";

/** docs/copy.md `account.theme_*`. */
const OPTIONS = [
  { value: "auto", label: "Otomatik" },
  { value: "light", label: "Açık" },
  { value: "dark", label: "Koyu" },
] as const;

type Preference = Theme | "auto";

function readPreference(): Preference {
  return parseTheme(document.documentElement.dataset.theme) ?? "auto";
}

/** Ust cubuktaki dugme de ayni `data-theme`i yazar; secim onunla eslesir. */
function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

function apply(next: Preference): void {
  const options = { secure: window.location.protocol === "https:" };
  if (next === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = next;
  // biome-ignore lint/suspicious/noDocumentCookie: tek degerli tercih cerezi; Cookie Store API her tarayicida yok.
  document.cookie =
    next === "auto" ? themeCookieRemoval(options) : themeCookieAssignment(next, options);
}

export function ThemeSettingClient({ initialTheme }: { initialTheme: Theme | null }) {
  const preference = useSyncExternalStore<Preference>(
    subscribe,
    readPreference,
    () => initialTheme ?? "auto",
  );

  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>Görünüm</legend>
      <div className={styles.options}>
        {OPTIONS.map((option) => (
          <label key={option.value} className={styles.option}>
            <input
              type="radio"
              name="theme"
              value={option.value}
              checked={preference === option.value}
              onChange={() => apply(option.value)}
              className={styles.input}
            />
            <span className={styles.label}>
              <span data-reserve-label={option.label}>{option.label}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
