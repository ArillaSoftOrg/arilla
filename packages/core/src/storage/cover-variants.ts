/**
 * Editoryal kapak türevleri (karar 0318 eki). Türev anahtarları master anahtarından (`hero_media_key`)
 * deterministik türer; master'ın GERÇEK genişliği `hero_media_width`'te durur.
 *
 *   master  trends/t7/<sha32>.webp          (en çok 1600 px uzun kenar; `hero_image_url` bunu gösterir)
 *   480w    trends/t7/<sha32>-480.webp      (yalnız master > 480 px ise üretilir)
 *   960w    trends/t7/<sha32>-960.webp      (yalnız master > 960 px ise üretilir)
 *
 * `srcset` yalnız GERÇEKTEN üretilen dosyaları ve her birinin gerçek piksel genişliğini bildirir:
 * türev genişliği hedefe eşittir (hedef < master olduğundan büyütme yoktur), master kendi genişliğiyle yer alır.
 */
import { isValidMediaKey } from "./media-keys.ts";

export const COVER_VARIANT_WIDTHS = [480, 960] as const;
export const COVER_MASTER_LONG_EDGE = 1600;
export const COVER_VARIANT_QUALITY = 80;

const MASTER_PATTERN = /^(trends\/[a-z0-9][a-z0-9-]{0,63}\/[0-9a-f]{32})\.webp$/;

/** Master anahtardan türev anahtarı; master geçerli bir kapak anahtarı değilse null. */
export function coverVariantKey(masterKey: string, width: number): string | null {
  const match = MASTER_PATTERN.exec(masterKey);
  if (!(match && isValidMediaKey(masterKey))) return null;
  return `${match[1]}-${width}.webp`;
}

/** Master genişliği için ÜRETİLEN türev genişlikleri (hedef master'dan KESİN küçükse; büyütme/kopya yok). */
export function coverVariantWidths(masterWidth: number): number[] {
  return COVER_VARIANT_WIDTHS.filter((w) => w < masterWidth);
}

export function coverVariantKeys(masterKey: string, masterWidth: number): string[] {
  return coverVariantWidths(masterWidth).flatMap((w) => coverVariantKey(masterKey, w) ?? []);
}

/**
 * `hero_image_url` + `hero_media_key` + `hero_media_width` -> `srcset`. Uyumsuz adres/anahtar, bilinmeyen
 * genişlik (eski/dış kapak) ya da tek dosya (türevsiz küçük master) için null: tek `src` yeterlidir.
 */
export function coverSrcSet(
  heroImageUrl: string | null,
  masterKey: string | null,
  masterWidth: number | null,
): string | null {
  if (!(heroImageUrl && masterKey && heroImageUrl.endsWith(masterKey))) return null;
  if (!(Number.isInteger(masterWidth) && (masterWidth as number) > 0)) return null;
  const width = masterWidth as number;
  const base = heroImageUrl.slice(0, heroImageUrl.length - masterKey.length);
  const parts: string[] = [];
  for (const w of coverVariantWidths(width)) {
    const key = coverVariantKey(masterKey, w);
    if (!key) return null;
    parts.push(`${base}${key} ${w}w`);
  }
  if (parts.length === 0) return null;
  parts.push(`${heroImageUrl} ${width}w`);
  return parts.join(", ");
}
