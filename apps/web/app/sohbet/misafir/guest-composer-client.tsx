"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, type KeyboardEvent, useRef, useState } from "react";
import { CHAT_COPY } from "../chat-copy.ts";
import { CHAT_MESSAGE_MAX, ChatComposer } from "../chat-shell-parts.tsx";
import { useAutosize } from "../use-autosize.ts";
import { useIsMobile } from "../use-is-mobile.ts";

export function GuestComposer({
  query,
  steps,
  locked,
}: {
  query: string;
  steps: readonly string[];
  locked: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const mobile = useIsMobile();
  useAutosize(input, draft);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const text = draft.trim().slice(0, CHAT_MESSAGE_MAX);
    if (locked || !text) return;
    const params = new URLSearchParams({ q: query, g: "1" });
    for (const step of steps) params.append("n", step);
    params.append("n", `t~${text}`);
    router.push(`/?${params.toString()}`);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  return (
    <ChatComposer
      draft={draft}
      onDraftChange={setDraft}
      onSubmit={submit}
      onKeyDown={onKeyDown}
      locked={locked}
      inputRef={input}
      {...(mobile ? { placeholder: CHAT_COPY.composerPlaceholderShort } : {})}
    />
  );
}
