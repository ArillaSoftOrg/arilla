"use client";

import { Button } from "@arilla/ui";

/** Sunucuda çizilen bir hata durumunu aynı adresle yeniden dener. */
export function ReloadButton({ label = "Tekrar dene" }: { label?: string }) {
  return (
    <Button variant="accent" shape="pill" onClick={() => window.location.reload()}>
      {label}
    </Button>
  );
}
