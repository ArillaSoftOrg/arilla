/**
 * E2/E3 icin disari acik tipler. `attribution/types.ts` deseniyle ayni: DB
 * satir sekli degil, cagiran kodun gordugu sozlesme.
 */
import type { AccountConsentKind, alert } from "@arilla/db";

export type AlertKind = (typeof alert.$inferSelect)["kind"];
/**
 * `/hesap` İzinler bölümündeki dört hesap rızası. Çerez kategorileri ve
 * aydınlatma kaydı (0037) bu tipe GİRMEZ; onlar `consent/` modülünden yazılır.
 */
export type ConsentKind = AccountConsentKind;

export interface ProductSummary {
  productId: number;
  slug: string;
  title: string;
  primaryImageUrl: string | null;
  minPrice: number | null;
  offerCount: number;
}

export interface SavedItemView extends ProductSummary {
  savedAt: Date;
}

export interface AlertView extends ProductSummary {
  alertId: number;
  kind: AlertKind;
  /** Kurus cinsinden. Yalnizca `kind === 'price_drop'` icin dolu. */
  targetPrice: number | null;
  /** Yalnizca `kind === 'size_restock'` icin dolu. */
  sizeNorm: string | null;
  isActive: boolean;
  triggeredAt: Date | null;
  createdAt: Date;
}

export interface HistoryItemView extends ProductSummary {
  viewedAt: Date;
  /** Marka adı (karar 0399); yoksa null. */
  brandName?: string | null;
}

export interface CreateAlertInput {
  userId: number;
  productId: number;
  kind: AlertKind;
  targetPrice?: number | null;
  sizeNorm?: string | null;
}
