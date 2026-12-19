"use server";

import {
  clearTrendCover,
  createTrend,
  createTrendTerm,
  moveTrend,
  renameTrendTerm,
  reorderTrendTerms,
  saveTrendEditor,
  searchTrendProducts,
  setTrendCoverSettings,
  setTrendCuration,
  setTrendFeatured,
  setTrendProducts,
  setTrendStatus,
  setTrendTermDescription,
  setTrendTermPriority,
  setTrendTermVisibility,
  type TrendProductsResult,
  TrendValidationError,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import { revalidatePath } from "next/cache";
import { requireCapability, requireFreshCapability } from "../../lib/dal.ts";
import { type TrendProductCardView, toCardView } from "./card-view.ts";
import type { ClassificationValue } from "./classification-ui.ts";

/**
 * `/yonetim/trendler` (karar 0086). İnce istemci: yetki (ikinci kez), doğrulama,
 * satır kilidi ve denetim kaydı core'da (`trends-admin.ts`). Her action
 * `trends.manage` + taze giriş ister: değişiklik kamuya açık `/trendler`'i etkiler.
 */
export type TrendActionResult =
  | { ok: true; changed: boolean }
  | { ok: false; message: string; reauthHref?: string };

const STALE = "Güvenlik için bu işlemden önce yeniden giriş yap (son girişin 1 saatten eski).";

function done(result: Awaited<ReturnType<typeof setTrendStatus>>): TrendActionResult {
  switch (result.status) {
    case "updated":
      revalidatePath("/yonetim/trendler");
      revalidatePath("/trendler", "layout");
      return { ok: true, changed: true };
    case "unchanged":
      return { ok: true, changed: false };
    case "not_found":
      return { ok: false, message: "Trend bulunamadı." };
    case "conflict":
      return { ok: false, message: "Trend bu arada değişti. Sayfayı yenileyip tekrar dene." };
    case "below_threshold":
      return {
        ok: false,
        message: `Yayın için en az ${result.required} gösterilebilir ürün gerekli (şu an ${result.showable}).`,
      };
  }
}

function failure(error: unknown): TrendActionResult {
  if (error instanceof TrendValidationError) return { ok: false, message: error.message };
  throw error;
}

export async function setTrendStatusAction(input: {
  trendId: number;
  next: string;
  expectedStatus: string;
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    return done(
      await setTrendStatus(getDatabase(), actor, {
        trendId: input?.trendId,
        next: input?.next,
        expectedStatus: input?.expectedStatus,
        reason: input?.reason,
      }),
    );
  } catch (error) {
    return failure(error);
  }
}

export async function setTrendFeaturedAction(input: {
  trendId: number;
  featured: boolean;
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    return done(
      await setTrendFeatured(getDatabase(), actor, {
        trendId: input?.trendId,
        featured: input?.featured,
        reason: input?.reason,
      }),
    );
  } catch (error) {
    return failure(error);
  }
}

export async function moveTrendAction(input: {
  trendId: number;
  direction: "up" | "down";
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    return done(
      await moveTrend(getDatabase(), actor, {
        trendId: input?.trendId,
        direction: input?.direction,
        reason: input?.reason,
      }),
    );
  } catch (error) {
    return failure(error);
  }
}

// --- Koleksiyon yönetimi (karar 0149) ------------------------------------------------------

function trendChanged(trendId: number, slug?: string) {
  revalidatePath("/yonetim/trendler");
  revalidatePath(`/yonetim/trendler/${trendId}`);
  revalidatePath("/trendler", "layout");
  if (slug) revalidatePath(`/trendler/${slug}`);
}

export async function createTrendAction(input: {
  slug: string;
  details: Record<string, unknown>;
  classification: ClassificationValue;
  curation: string;
  featured: boolean;
  reason: string;
}): Promise<TrendActionResult & { trendId?: number }> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    const result = await createTrend(getDatabase(), actor, {
      slug: input?.slug,
      details: input?.details,
      classification: input?.classification,
      curation: input?.curation,
      featured: input?.featured,
      reason: input?.reason,
    });
    if (result.status === "slug_taken") {
      return {
        ok: false,
        message: "Bu adres başka bir trendde kullanılıyor; başka bir adres seç.",
      };
    }
    revalidatePath("/yonetim/trendler");
    return { ok: true, changed: true, trendId: result.trendId };
  } catch (error) {
    return failure(error);
  }
}

/**
 * Ayrıntılar + kategori/tema sınıflandırması TEK işlemde (karar 0317). Eski `category` kolonu
 * istemciden alınmaz; ilişkilerden türetilir. Eski yalnız-ayrıntı eylemi kaldırıldı: kategori
 * kolonunu doğrudan yazan bir kapı kalmasın.
 */
export async function saveTrendEditorAction(input: {
  trendId: number;
  expectedDetails: Record<string, unknown>;
  nextDetails: Record<string, unknown>;
  expectedClassification: ClassificationValue;
  nextClassification: ClassificationValue;
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    const result = await saveTrendEditor(getDatabase(), actor, {
      trendId: input?.trendId,
      expectedDetails: input?.expectedDetails,
      nextDetails: input?.nextDetails,
      expectedClassification: input?.expectedClassification,
      nextClassification: input?.nextClassification,
      reason: input?.reason,
    });
    if (result.status === "invalid_terms") {
      return {
        ok: false,
        message:
          "Seçilen kategori/tema artık kullanılamıyor (silinmiş, gizlenmiş ya da türü uyumsuz). Sayfayı yenile.",
      };
    }
    if (result.status === "updated") {
      trendChanged(input.trendId);
      return { ok: true, changed: true };
    }
    return done(result);
  } catch (error) {
    return failure(error);
  }
}

export async function setTrendCurationAction(input: {
  trendId: number;
  next: string;
  expected: string;
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    const result = await setTrendCuration(getDatabase(), actor, {
      trendId: input?.trendId,
      next: input?.next,
      expected: input?.expected,
      reason: input?.reason,
    });
    if (result.status === "updated") trendChanged(input.trendId);
    return done(result);
  } catch (error) {
    return failure(error);
  }
}

function productsMessage(result: TrendProductsResult): TrendActionResult {
  switch (result.status) {
    case "not_manual":
      return {
        ok: false,
        message: "Otomatik koleksiyonun ürünleri curate işinindir; önce türü “Elle seçilmiş” yap.",
      };
    case "archived":
      return { ok: false, message: "Arşivdeki koleksiyonun ürünleri değişmez; önce taslağa al." };
    case "invalid_products":
      return {
        ok: false,
        message: `Yayında olmayan ya da bulunamayan ürün: ${result.productIds.join(", ")}.`,
      };
    case "below_threshold":
      return {
        ok: false,
        message: `Yayındaki koleksiyonda en az ${result.required} gösterilebilir ürün kalmalı (yeni listede ${result.showable}).`,
      };
    default:
      return done(result);
  }
}

export async function setTrendProductsAction(input: {
  trendId: number;
  productIds: number[];
  expectedProductIds: number[];
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    const result = await setTrendProducts(getDatabase(), actor, {
      trendId: input?.trendId,
      productIds: input?.productIds,
      expectedProductIds: input?.expectedProductIds,
      reason: input?.reason,
    });
    if (result.status === "updated") trendChanged(input.trendId);
    return productsMessage(result);
  } catch (error) {
    return failure(error);
  }
}

/** Salt okunur ürün araması (taze giriş gerekmez; yine `trends.manage` + `catalog.read`). */
export async function searchTrendProductsAction(input: {
  query: string;
  before?: number;
}): Promise<
  | { ok: true; rows: TrendProductCardView[]; nextBefore: number | null }
  | { ok: false; message: string }
> {
  const { actor } = await requireCapability("trends.manage");
  try {
    const result = await searchTrendProducts(getDatabase(), actor, {
      query: input?.query,
      before: input?.before,
    });
    return { ok: true, rows: result.rows.map(toCardView), nextBefore: result.nextBefore };
  } catch (error) {
    if (error instanceof TrendValidationError) return { ok: false, message: error.message };
    throw error;
  }
}

// --- Kategori/tema terimleri (karar 0317) ---------------------------------------------------------

type TermResult = { status: string; termId?: number };

function termDone(result: TermResult): TrendActionResult {
  switch (result.status) {
    case "created":
    case "updated":
      revalidatePath("/yonetim/trendler", "layout");
      return { ok: true, changed: true };
    case "unchanged":
      return { ok: true, changed: false };
    case "not_found":
      return { ok: false, message: "Terim bulunamadı." };
    case "slug_taken":
      return {
        ok: false,
        message: "Bu slug başka bir terimde kullanılıyor (kategori ve temalar ortak).",
      };
    case "invalid_set":
      return { ok: false, message: "Sıra listesi türdeki tüm terimleri içermeli. Sayfayı yenile." };
    default:
      return { ok: false, message: "Terim bu arada değişti. Sayfayı yenileyip tekrar dene." };
  }
}

export async function createTrendTermAction(input: {
  kind: string;
  slug: string;
  label: string;
  description?: string;
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    return termDone(
      await createTrendTerm(getDatabase(), actor, {
        kind: input?.kind,
        slug: input?.slug,
        label: input?.label,
        description: input?.description,
        reason: input?.reason,
      }),
    );
  } catch (error) {
    return failure(error);
  }
}

export async function renameTrendTermAction(input: {
  termId: number;
  expectedLabel: string;
  label: string;
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    return termDone(
      await renameTrendTerm(getDatabase(), actor, {
        termId: input?.termId,
        expectedLabel: input?.expectedLabel,
        label: input?.label,
        reason: input?.reason,
      }),
    );
  } catch (error) {
    return failure(error);
  }
}

export async function setTrendTermVisibilityAction(input: {
  termId: number;
  expectedVisible: boolean;
  visible: boolean;
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    return termDone(
      await setTrendTermVisibility(getDatabase(), actor, {
        termId: input?.termId,
        expectedVisible: input?.expectedVisible,
        visible: input?.visible,
        reason: input?.reason,
      }),
    );
  } catch (error) {
    return failure(error);
  }
}

export async function setTrendTermDescriptionAction(input: {
  termId: number;
  expectedDescription: string | null;
  description: string;
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    return termDone(
      await setTrendTermDescription(getDatabase(), actor, {
        termId: input?.termId,
        expectedDescription: input?.expectedDescription,
        description: input?.description,
        reason: input?.reason,
      }),
    );
  } catch (error) {
    return failure(error);
  }
}

export async function setTrendTermPriorityAction(input: {
  termId: number;
  expectedRank: number;
  rank: number;
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    return termDone(
      await setTrendTermPriority(getDatabase(), actor, {
        termId: input?.termId,
        expectedRank: input?.expectedRank,
        rank: input?.rank,
        reason: input?.reason,
      }),
    );
  } catch (error) {
    return failure(error);
  }
}

export async function reorderTrendTermsAction(input: {
  kind: string;
  orderedIds: number[];
  expectedIds: number[];
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    return termDone(
      await reorderTrendTerms(getDatabase(), actor, {
        kind: input?.kind,
        orderedIds: input?.orderedIds,
        expectedIds: input?.expectedIds,
        reason: input?.reason,
      }),
    );
  } catch (error) {
    return failure(error);
  }
}

// --- Editoryal kapak (karar 0318) ----------------------------------------------------------
// Dosya yükleme `POST /api/yonetim/trendler/[id]/kapak` (multipart, ilerleme için); odak/kaynak
// kaydı ve kaldırma server action'larıdır. `expected` formun açıldığı andaki kapak durumudur.

export interface CoverExpected {
  heroImageUrl: string | null;
  heroMediaKey: string | null;
}
export interface CoverProvenanceInput {
  kind: string;
  note: string;
  licenseRef: string;
  aiProvider: string;
  aiModel: string;
}

function coverChanged(trendId: number) {
  revalidatePath("/yonetim/trendler");
  revalidatePath(`/yonetim/trendler/${trendId}`);
  revalidatePath("/trendler", "layout");
}

const COVER_CONFLICT =
  "Kapak bu arada değişti (başka bir sekme ya da yönetici). Sayfayı yenileyip tekrar dene.";

export async function setTrendCoverSettingsAction(input: {
  trendId: number;
  expected: CoverExpected;
  focal?: { x: number; y: number } | null;
  provenance?: CoverProvenanceInput;
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    const result = await setTrendCoverSettings(getDatabase(), actor, {
      trendId: input?.trendId,
      expected: input?.expected,
      ...(input?.focal !== undefined
        ? { focalX: input.focal?.x ?? null, focalY: input.focal?.y ?? null }
        : {}),
      ...(input?.provenance !== undefined ? { provenance: input.provenance } : {}),
      reason: input?.reason,
    });
    switch (result.status) {
      case "updated":
        coverChanged(input.trendId);
        return { ok: true, changed: true };
      case "unchanged":
        return { ok: true, changed: false };
      case "not_found":
        return { ok: false, message: "Trend bulunamadı." };
      case "no_cover":
        return { ok: false, message: "Önce bir kapak görseli yükle." };
      case "conflict":
        return { ok: false, message: COVER_CONFLICT };
    }
  } catch (error) {
    return failure(error);
  }
}

export async function clearTrendCoverAction(input: {
  trendId: number;
  expected: CoverExpected;
  reason: string;
}): Promise<TrendActionResult> {
  const { actor, fresh, reauthHref } = await requireFreshCapability("trends.manage");
  if (!fresh) return { ok: false, message: STALE, reauthHref };
  try {
    const result = await clearTrendCover(getDatabase(), actor, {
      trendId: input?.trendId,
      expected: input?.expected,
      reason: input?.reason,
    });
    switch (result.status) {
      case "cleared":
        coverChanged(input.trendId);
        return { ok: true, changed: true };
      case "unchanged":
        return { ok: true, changed: false };
      case "not_found":
        return { ok: false, message: "Trend bulunamadı." };
      case "conflict":
        return { ok: false, message: COVER_CONFLICT };
    }
  } catch (error) {
    return failure(error);
  }
}
