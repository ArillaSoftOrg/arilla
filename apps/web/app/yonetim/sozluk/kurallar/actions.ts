"use server";

import {
  activateRuleSet,
  addRuleSurface,
  decideRuleCandidate,
  importBuiltinRules,
  publishRuleSet,
  RuleAdminError,
  RuleSetValidationError,
  saveNegativeRule,
  saveRuleClass,
  saveRuleType,
  setRuleSurfaceEnabled,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCapability } from "../../../lib/dal.ts";

/**
 * `/yonetim/sozluk/kurallar` (karar 0225). Formlar istemci betigi olmadan calisir; her action yetkiyi
 * burada ve core'da denetler, girdiyi core dogrular, sonuc sayfaya `?ok=` / `?hata=` ile doner.
 * Gecersiz ya da eksik girdi hicbir sey yazmaz (yetki matrisi bunu bos FormData ile dener).
 */
const PAGE = "/yonetim/sozluk/kurallar";

function text(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" ? value : undefined;
}

function int(formData: FormData, key: string): number | undefined {
  const raw = text(formData, key);
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : Number.NaN;
}

async function run(work: () => Promise<string>): Promise<never> {
  let target: string;
  try {
    target = `${PAGE}?ok=${encodeURIComponent(await work())}`;
  } catch (error) {
    if (error instanceof RuleSetValidationError) {
      target = `${PAGE}?hata=${encodeURIComponent(`Yayınlanamadı: ${error.issues.slice(0, 3).join("; ")}`)}`;
    } else if (error instanceof RuleAdminError) {
      target = `${PAGE}?hata=${encodeURIComponent(error.message)}`;
    } else {
      throw error;
    }
  }
  revalidatePath(PAGE);
  redirect(target);
}

export async function importBuiltinRulesAction(formData: FormData): Promise<void> {
  const { actor } = await requireCapability("dictionary.write");
  await run(async () => {
    const counts = await importBuiltinRules(getDatabase(), actor, {
      confirm: text(formData, "confirm"),
    });
    return `Yerleşik set taslağa alındı: ${counts.rules} kural, ${counts.surfaces} yüzey.`;
  });
}

export async function saveRuleTypeAction(formData: FormData): Promise<void> {
  const { actor } = await requireCapability("dictionary.write");
  await run(async () => {
    await saveRuleType(getDatabase(), actor, {
      id: text(formData, "id"),
      enabled: text(formData, "enabled") !== "off",
      note: text(formData, "note"),
      rowVersion: int(formData, "rowVersion"),
    });
    return "Tür kaydedildi (taslak).";
  });
}

export async function saveRuleClassAction(formData: FormData): Promise<void> {
  const { actor } = await requireCapability("dictionary.write");
  await run(async () => {
    await saveRuleClass(getDatabase(), actor, {
      id: text(formData, "id"),
      kind: text(formData, "kind"),
      enabled: text(formData, "enabled") !== "off",
      note: text(formData, "note"),
      rowVersion: int(formData, "rowVersion"),
    });
    return "Sınıf kaydedildi (taslak).";
  });
}

export async function addRuleSurfaceAction(formData: FormData): Promise<void> {
  const { actor } = await requireCapability("dictionary.write");
  await run(async () => {
    await addRuleSurface(getDatabase(), actor, {
      owner: text(formData, "owner"),
      ownerId: text(formData, "ownerId"),
      lang: text(formData, "lang"),
      surface: text(formData, "surface"),
      match: text(formData, "match"),
      strength: text(formData, "strength"),
    });
    return "Yüzey eklendi (taslak).";
  });
}

export async function toggleRuleSurfaceAction(formData: FormData): Promise<void> {
  const { actor } = await requireCapability("dictionary.write");
  await run(async () => {
    await setRuleSurfaceEnabled(getDatabase(), actor, {
      id: int(formData, "id"),
      enabled: text(formData, "enabled") === "on",
    });
    return "Yüzey güncellendi (taslak).";
  });
}

export async function saveNegativeRuleAction(formData: FormData): Promise<void> {
  const { actor } = await requireCapability("dictionary.write");
  await run(async () => {
    const typeId = text(formData, "typeId");
    await saveNegativeRule(getDatabase(), actor, {
      typeId: typeId === "*" ? null : typeId,
      classId: text(formData, "classId"),
      behavior: text(formData, "behavior"),
      minMainInPool: int(formData, "minMainInPool"),
      enabled: text(formData, "enabled") !== "off",
      rowVersion: int(formData, "rowVersion"),
    });
    return "Kural kaydedildi (taslak). Etkili olması için yayınlayın.";
  });
}

export async function publishRuleSetAction(formData: FormData): Promise<void> {
  const { actor } = await requireCapability("dictionary.write");
  await run(async () => {
    if (text(formData, "confirm") !== "yayinla") {
      throw new RuleAdminError("invalid", "Onay için 'yayinla' yazın.");
    }
    const result = await publishRuleSet(getDatabase(), actor, { note: text(formData, "note") });
    return `Sürüm ${result.version} yayınlandı (${result.ruleCount} kural); en geç 30 sn içinde etkin.`;
  });
}

export async function activateRuleSetAction(formData: FormData): Promise<void> {
  const { actor } = await requireCapability("dictionary.write");
  await run(async () => {
    const version = int(formData, "version");
    if (version === undefined) throw new RuleAdminError("invalid", "Sürüm seçin.");
    await activateRuleSet(getDatabase(), actor, { version, reason: text(formData, "reason") });
    return version === 0 ? "Yerleşik sete dönüldü." : `Sürüm ${version} etkinleştirildi.`;
  });
}

export async function decideRuleCandidateAction(formData: FormData): Promise<void> {
  const { actor } = await requireCapability("dictionary.write");
  await run(async () => {
    const decision = text(formData, "decision");
    await decideRuleCandidate(getDatabase(), actor, {
      id: int(formData, "id"),
      decision,
      classId: text(formData, "classId") || undefined,
    });
    return decision === "accept" ? "Aday kabul edildi (taslak)." : "Aday reddedildi.";
  });
}
