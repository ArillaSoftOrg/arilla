"use client";

import { useEffect, useState } from "react";
import { type ProgressStep, progressLabel } from "./chat-progress.ts";

/** `active` boyunca geçen süreye göre etiket; `active` bitince sıfırlanır. */
export function useProgressLabel(active: boolean, steps: readonly ProgressStep[]): string | null {
  const [elapsed, setElapsed] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: adımlar sabit modül sabitidir.
  useEffect(() => {
    if (!active) {
      setElapsed(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => setElapsed(Date.now() - startedAt), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return progressLabel(elapsed, steps);
}
