"use server";

import {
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
import { requireCapability } from "../../../../lib/dal.ts";

/**
 * Trendyol zamanlama şablonları (karar 0229). Yetki iki kez denetlenir (burada ve core'da);
 * her değişiklik core'da aynı işlemde denetim kaydına yazılır. Form istemci betiği gerektirmez.
 * Şablon yalnızca adres listesidir; kota ve istek bütçesi kaynak politikasındandır.
 */
const PAGE = "/yonetim/katalog/toplama/trendyol";
const FORM_MARKER = "collection-template";

function back(message: { ok?: string; hata?: string }): never {
  const q = new URLSearchParams();
  if (message.ok) q.set("sablon_ok", message.ok);
  if (message.hata) q.set("sablon_hata", message.hata);
  revalidatePath(PAGE);
  redirect(`${PAGE}?${q.toString()}#sablonlar`);
}

function describe(error: TemplateError): string {
  const first = error.issues
    .slice(0, 5)
    .map((i) => `satır ${i.line}: ${TEMPLATE_ISSUE_TEXT[i.reason]}`)
    .join(" ");
  return first ? `${error.message} ${first}` : error.message;
}

async function guard() {
  const { actor } = await requireCapability("catalog.write");
  if (!isSourceFlagEnabled("trendyol")) notFound();
  return actor;
}

function intOrNaN(value: FormDataEntryValue | null): number {
  return typeof value === "string" && /^[0-9]{1,9}$/.test(value) ? Number(value) : Number.NaN;
}

export async function saveTemplateAction(formData: FormData): Promise<void> {
  const actor = await guard();
  if (formData.get("form") !== FORM_MARKER) back({ hata: "Form geçersiz, sayfayı yenileyin." });
  const idRaw = formData.get("id");
  const id = idRaw === null || idRaw === "" ? undefined : intOrNaN(idRaw);
  if (id !== undefined && !Number.isSafeInteger(id)) back({ hata: "Şablon kimliği geçersiz." });
  try {
    await saveCollectionTemplate(getDatabase(), actor, {
      ...(id === undefined ? {} : { id }),
      source: "trendyol",
      name: String(formData.get("name") ?? ""),
      urlsText: String(formData.get("urls") ?? ""),
      pagesPerList: intOrNaN(formData.get("pagesPerList")),
      enabled: formData.get("enabled") === "on",
    });
  } catch (error) {
    if (error instanceof TemplateError) back({ hata: describe(error) });
    throw error;
  }
  back({ ok: "Şablon kaydedildi." });
}

export async function toggleTemplateAction(formData: FormData): Promise<void> {
  const actor = await guard();
  const id = intOrNaN(formData.get("id"));
  if (!Number.isSafeInteger(id)) back({ hata: "Şablon kimliği geçersiz." });
  try {
    await setCollectionTemplateEnabled(
      getDatabase(),
      actor,
      id,
      formData.get("enabled") === "true",
    );
  } catch (error) {
    if (error instanceof TemplateError) back({ hata: describe(error) });
    throw error;
  }
  back({ ok: "Şablon güncellendi." });
}

export async function deleteTemplateAction(formData: FormData): Promise<void> {
  const actor = await guard();
  const id = intOrNaN(formData.get("id"));
  if (!Number.isSafeInteger(id)) back({ hata: "Şablon kimliği geçersiz." });
  // Yıkıcı işlem: onay kutusu işaretli gelmezse silinmez (istemci betiği olmadan çalışan onay).
  if (formData.get("confirm") !== "on") back({ hata: "Silmek için onay kutusunu işaretleyin." });
  try {
    await deleteCollectionTemplate(getDatabase(), actor, id);
  } catch (error) {
    if (error instanceof TemplateError) back({ hata: describe(error) });
    throw error;
  }
  back({ ok: "Şablon silindi." });
}
