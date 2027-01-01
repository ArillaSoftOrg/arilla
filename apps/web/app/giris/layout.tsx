import { SkipLink } from "@arilla/ui";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { HOME_COPY } from "../home-copy.ts";

/** `/giris`: pazarlama navigasyonundan ayrilmis, odakli auth ekrani. */
export const metadata: Metadata = {
  title: "Giriş",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <SkipLink>{HOME_COPY.skipToContent}</SkipLink>
      {children}
    </>
  );
}
