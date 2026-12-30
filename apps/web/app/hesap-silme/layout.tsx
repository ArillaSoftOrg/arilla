import type { ReactNode } from "react";
import { SubpageShell } from "../public-site-shell.tsx";

/** Public site kabuğu (header + footer). Sayfa girişsiz de açılır (mağaza şartı, karar 0345). */
export default function Layout({ children }: { children: ReactNode }) {
  return <SubpageShell currentPath="/hesap-silme">{children}</SubpageShell>;
}
