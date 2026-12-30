import type { ReactNode } from "react";
import styles from "./account.module.css";

/**
 * Hesap merkezinin ortak sunum parçaları (karar 0374). Yalnız görünüm: veri, yetki ve eylem
 * sayfalarda kalır. İkonlar satır içidir (üçüncü taraf ikon dosyası çekilmez).
 */
const PATHS = {
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c1-4.500 4.500-6 8-6s7 1.500 8 6",
  shield: "M12 3 4.500 6v6c0 4.500 3 7.500 7.500 9 4.500-1.500 7.500-4.500 7.500-9V6Z",
  devices:
    "M5 4h9a2 2 0 0 1 2 2v4M16 10h4a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1ZM12 15H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M6 20h6M9 15v5",
  lock: "M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1ZM8 11V8a4 4 0 0 1 8 0v3",
  laptop: "M6 5h12a1 1 0 0 1 1 1v9H5V6a1 1 0 0 1 1-1ZM2 19h20",
  phone: "M9 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM11 18h2",
  app: "M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4ZM8 15V9l4 4 4-4v6",
  out: "M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h10",
  chevron: "m9 6 6 6-6 6",
  back: "m15 6-6 6 6 6",
  download: "M12 4v11m0 0-4-4m4 4 4-4M5 20h14",
  trash: "M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13",
  heart: "M12 20s-8-5-8-11a4.500 4.500 0 0 1 8-2.800A4.500 4.500 0 0 1 20 9c0 6-8 11-8 11Z",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15ZM10 21h4",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3.500 2",
  library: "M5 4h4v16H5zM11 4h4v16h-4zM17 5l3 .700-3 14.300-3-.700",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={styles.icon}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export function IconTile({ name, highlight = false }: { name: IconName; highlight?: boolean }) {
  return (
    <span className={highlight ? `${styles.tile} ${styles.tileHighlight}` : styles.tile}>
      <Icon name={name} />
    </span>
  );
}

export function PageHeader({ title, lead }: { title: string; lead?: string }) {
  return (
    <header className={styles.header}>
      <h1 className={styles.title}>{title}</h1>
      {lead ? <p className={styles.lead}>{lead}</p> : null}
    </header>
  );
}

export function Section({
  id,
  title,
  action,
  danger = false,
  hideTitle = false,
  className,
  children,
}: {
  /** Başlığın kimliği; bölüm onunla adlandırılır. */
  id: string;
  title: ReactNode;
  action?: ReactNode;
  danger?: boolean;
  /** Başlık yalnız ekran okuyucuya kalır (içerik kendini etiketliyorsa). */
  hideTitle?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={className ? `${styles.section} ${className}` : styles.section}
      aria-labelledby={id}
    >
      <div className={hideTitle ? styles.srOnly : styles.sectionHead}>
        <h2
          id={id}
          className={danger ? `${styles.sectionTitle} ${styles.dangerTitle}` : styles.sectionTitle}
        >
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
