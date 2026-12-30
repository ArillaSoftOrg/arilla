import type { SessionUser } from "@arilla/core";
import styles from "./account.module.css";
import type { IconName } from "./account-ui.tsx";

/** Ayar bölümleri: masaüstü sütunu ve mobil `/hesap` listesi aynı kaynaktan. */
export const ACCOUNT_SECTIONS = [
  { href: "/hesap/sifre", label: "Güvenlik", icon: "shield", hint: "Şifre ve hesap" },
  {
    href: "/hesap/oturumlar",
    label: "Oturumlar ve cihazlar",
    icon: "devices",
    hint: "Açık oturumların",
  },
  { href: "/hesap/gizlilik", label: "Gizlilik", icon: "lock", hint: "Tercihler ve verilerin" },
] as const satisfies readonly { href: string; label: string; icon: IconName; hint: string }[];

export interface AccountIdentity {
  name: string;
  /** 0025: telefonla ya da e-postasız Apple ile giren kullanıcıda e-posta yok. */
  email: string;
  initial: string;
  avatarUrl: string | null;
}

export function accountIdentity(user: SessionUser): AccountIdentity {
  const email = user.email ?? "E-posta bağlı değil";
  const name = user.displayName?.trim() || "ManiCepte kullanıcısı";
  return {
    name,
    email,
    initial: (name.charAt(0) || "M").toLocaleUpperCase("tr-TR"),
    avatarUrl: user.avatarUrl ?? null,
  };
}

export function Avatar({ identity, large }: { identity: AccountIdentity; large?: boolean }) {
  return (
    <span
      className={large ? `${styles.avatar} ${styles.avatarLarge}` : styles.avatar}
      style={
        identity.avatarUrl
          ? { backgroundImage: `url(${JSON.stringify(identity.avatarUrl)})` }
          : undefined
      }
      aria-hidden="true"
    >
      {identity.avatarUrl ? null : identity.initial}
    </span>
  );
}
