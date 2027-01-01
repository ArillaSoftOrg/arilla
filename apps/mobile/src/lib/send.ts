import * as Crypto from "expo-crypto";
import { File } from "expo-file-system";
import { api } from "./api";

export interface Draft {
  text: string;
  photo: string | null;
}

/** Anahtar taslakla yaşar: tekrar deneme ikinci mesaj açmaz. */
export const newRequestKey = () => Crypto.randomUUID();

function form(fields: Record<string, string>, photo: string): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  data.append("photo", new File(photo) as unknown as Blob);
  return data;
}

export async function createChat(draft: Draft, requestKey: string): Promise<string> {
  const fields = { message: draft.text, requestKey };
  const { id } = await api<{ id: string }>("chats", {
    method: "POST",
    ...(draft.photo ? { form: form(fields, draft.photo) } : { body: fields }),
  });
  return id;
}

export type ChatRequest =
  /** `questionId`: yalnız soru kartının içinden yazılan cevapta (karar 0412); alt kutu göndermez. */
  | { kind: "text"; text: string; questionId?: string }
  | { kind: "skip"; questionId: string }
  | { kind: "option"; questionId: string; value: string; values?: string[] };

export async function sendMessage(
  id: string,
  request: ChatRequest,
  requestKey: string,
  photo: string | null = null,
): Promise<void> {
  await api(`chats/${id}/messages`, {
    method: "POST",
    ...(photo
      ? { form: form({ request: JSON.stringify(request), requestKey }, photo) }
      : { body: { request, requestKey } }),
  });
}
