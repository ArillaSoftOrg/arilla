"use server";

import {
  collectionSourceDef,
  deleteCollectionTemplate,
  isSourceFlagEnabled,
  saveCollectionTemplate,
  setCollectionTemplateEnabled,
  TEMPLATE_ISSUE_TEXT,
  TemplateError,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { requireCapability } from "../../../lib/dal.ts";
import { COLLECTION_PAGE_PATH, COLLECTION_PAGE_PATHS } from "./document-load.ts";

/**
 * Zamanlama şablonları, tüm kaynaklar için (karar 0229, 0230). Yetki iki kez denetlenir (burada
 * ve core'da); her değişiklik core'da aynı işlemde denetim kaydına yazılır. Form istemci betiği
 * gerektirmez. Şablon yalnızca adres (Trendyol) ya da sorgu (Hepsiburada) listesidir; kota ve
 * istek bütçesi kaynak politikasındandır.
 */
const FORM_MARKER = "collection-template";

interface Target {
  source: string;
  /** Formun gönderildiği toplama yolu (kök ya da Trendyol yolu); yalnız bilinen yollar. */
  page: string;
}

function back(target: Target, message: { ok?: string; hata?: string }): never {
  const q = new URLSearchParams({ kaynak: target.source });
  if (message.ok) q.set("sablon_ok", message.ok);
  if (message.hata) q.set("sablon_hata", message.hata);
  revalidatePath(target.page);
  redirect(`${target.page}?${q.toString()}#sablonlar-${target.source}`);
}

function describe(error: TemplateError): string {
  const first = error.issues
    .slice(0, 5)
    .map((i) => `satır ${i.line}: ${TEMPLATE_ISSUE_TEXT[i.reason]}`)
    .join(" ");
  return first ? `${error.message} ${first}` : error.message;
}

async function guard(formData: FormData) {
  const { actor } = await requireCapability("catalog.write");
  const source = String(formData.get("source") ?? "");
  if (!collectionSourceDef(source) || !isSourceFlagEnabled(source)) notFound();
  const pageRaw = String(formData.get("page") ?? "");
  const page = COLLECTION_PAGE_PATHS.includes(pageRaw) ? pageRaw : COLLECTION_PAGE_PATH;
  return { actor, target: { source, page } };
}

function intOrNaN(value: FormDataEntryValue | null): number {
  return typeof value === "string" && /^[0-9]{1,9}$/.test(value) ? Number(value) : Number.NaN;
}

export async function saveTemplateAction(formData: FormData): Promise<void> {
  const { actor, target } = await guard(formData);
  if (formData.get("form") !== FORM_MARKER)
    back(target, { hata: "Form geçersiz, sayfayı yenileyin." });
  const idRaw = formData.get("id");
  const id = idRaw === null || idRaw === "" ? undefined : intOrNaN(idRaw);
  if (id !== undefined && !Number.isSafeInteger(id))
    back(target, { hata: "Şablon kimliği geçersiz." });
  try {
    await saveCollectionTemplate(getDatabase(), actor, {
      ...(id === undefined ? {} : { id }),
      source: target.source,
      name: String(formData.get("name") ?? ""),
      itemsText: String(formData.get("items") ?? ""),
      pagesPerList: intOrNaN(formData.get("pagesPerList")),
      enabled: formData.get("enabled") === "on",
    });
  } catch (error) {
    if (error instanceof TemplateError) back(target, { hata: describe(error) });
    throw error;
  }
  back(target, { ok: "Şablon kaydedildi." });
}

export async function toggleTemplateAction(formData: FormData): Promise<void> {
  const { actor, target } = await guard(formData);
  const id = intOrNaN(formData.get("id"));
  if (!Number.isSafeInteger(id)) back(target, { hata: "Şablon kimliği geçersiz." });
  try {
    await setCollectionTemplateEnabled(
      getDatabase(),
      actor,
      id,
      formData.get("enabled") === "true",
    );
  } catch (error) {
    if (error instanceof TemplateError) back(target, { hata: describe(error) });
    throw error;
  }
  back(target, { ok: "Şablon güncellendi." });
}

export async function deleteTemplateAction(formData: FormData): Promise<void> {
  const { actor, target } = await guard(formData);
  const id = intOrNaN(formData.get("id"));
  if (!Number.isSafeInteger(id)) back(target, { hata: "Şablon kimliği geçersiz." });
  // Yıkıcı işlem: onay kutusu işaretli gelmezse silinmez (istemci betiği olmadan çalışan onay).
  if (formData.get("confirm") !== "on")
    back(target, { hata: "Silmek için onay kutusunu işaretleyin." });
  try {
    await deleteCollectionTemplate(getDatabase(), actor, id);
  } catch (error) {
    if (error instanceof TemplateError) back(target, { hata: describe(error) });
    throw error;
  }
  back(target, { ok: "Şablon silindi." });
}
