/**
 * Editoryal kapak türevleri (karar 0318 eki). Şemaya yeni kolon eklenmez: türev anahtarları master
 * anahtarından (`hero_media_key`) deterministik türetilir.
 *
 *   master  trends/t7/<sha32>.webp          (en çok 1600 px uzun kenar; `hero_image_url` bunu gösterir)
 *   480w    trends/t7/<sha32>-480.webp
 *   960w    trends/t7/<sha32>-960.webp
 *
 * Master `srcset`te "1600w" sınıfı olarak yer alır. Türevler büyütmez (`withoutEnlargement`): master
 * 1600 pikselden darsa (en az 1200) ya da dikeyse sınıf adı gerçek genişlikten biraz büyük kalır;
 * bu tarayıcıyı en fazla bir adım yukarı seçtirir, görsel bozulmaz.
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

export function coverVariantKeys(masterKey: string): string[] {
  return COVER_VARIANT_WIDTHS.flatMap((w) => coverVariantKey(masterKey, w) ?? []);
}

/**
 * `hero_image_url` + `hero_media_key` -> `srcset`. URL, anahtarla bitmiyorsa (başka kaynaktan geldiyse)
 * ya da anahtar geçersizse null: eski kapaklar tek adresle çalışmaya devam eder.
 */
export function coverSrcSet(heroImageUrl: string | null, masterKey: string | null): string | null {
  if (!(heroImageUrl && masterKey && heroImageUrl.endsWith(masterKey))) return null;
  const base = heroImageUrl.slice(0, heroImageUrl.length - masterKey.length);
  const parts: string[] = [];
  for (const width of COVER_VARIANT_WIDTHS) {
    const key = coverVariantKey(masterKey, width);
    if (!key) return null;
    parts.push(`${base}${key} ${width}w`);
  }
  parts.push(`${heroImageUrl} ${COVER_MASTER_LONG_EDGE}w`);
  return parts.join(", ");
}
