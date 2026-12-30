"use client";

import { DeleteChatDialog, HeaderPillButton, TrashIcon } from "@arilla/ui";
import { useState } from "react";
import { CHAT_DELETE_COPY } from "../kutuphane/library-copy.ts";
import { deleteConversationAction } from "./delete-action.ts";

/** Açık sohbetin çubuğundaki "Sohbeti sil" (karar 0367). Silinince ana sayfaya döner. */
export function ChatDeleteButton({ conversationId }: { conversationId: string }) {
  const [open, setOpen] = useState(false);
  // Tam yükleme: `replace` silinen sohbeti geçmişte bırakmaz, istemci yoklamaları da durur.
  const leave = () => window.location.replace("/");

  return (
    <>
      <HeaderPillButton
        icon={<TrashIcon size={18} />}
        label={CHAT_DELETE_COPY.open}
        aria-haspopup="dialog"
        // Dar sohbet çubuğu bu işarete göre yer açar (HomeHeader ve LibraryMenu stilleri).
        data-chat-delete=""
        onClick={() => setOpen(true)}
      />
      {open ? (
        <DeleteChatDialog
          copy={CHAT_DELETE_COPY}
          conversationId={conversationId}
          action={deleteConversationAction}
          onDeleted={leave}
          onDismiss={(gone) => (gone ? leave() : setOpen(false))}
        />
      ) : null}
    </>
  );
}
