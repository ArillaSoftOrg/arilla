"use client";

import { type ComponentProps, useEffect, useRef } from "react";
import { syncDraftState } from "./filter-draft.ts";

/** A plain GET form; the script only keeps the applied-filter colours off edited values. */
export function AppliedFilterForm(props: Omit<ComponentProps<"form">, "ref">) {
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    const sync = () => syncDraftState(form);
    sync();
    form.addEventListener("input", sync);
    form.addEventListener("change", sync);
    // The browser may restore edited values when the page comes back from history.
    window.addEventListener("pageshow", sync);
    return () => {
      form.removeEventListener("input", sync);
      form.removeEventListener("change", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, []);

  return <form ref={ref} {...props} />;
}
