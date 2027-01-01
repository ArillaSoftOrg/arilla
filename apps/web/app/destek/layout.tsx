import type { ReactNode } from "react";
import { SubpageShell } from "../public-site-shell.tsx";

/** Public site kabuğu. */
export default function Layout({ children }: { children: ReactNode }) {
  return <SubpageShell currentPath="/destek">{children}</SubpageShell>;
}
