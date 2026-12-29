/**
 * Başlık uygunluğu (docs/decisions/0322, Faz C-1): bir başlık, sorgunun HEDEFLEDİĞİ ürün türünün kendisi mi?
 * Saf: DB, ağ, model, ortam değişkeni yok. Katalog yeterliliği (`live-adequacy.ts`) ve harici ürün uyumu
 * (`live-fit.ts`) AYNI kararı verir; ikinci bir kural seti yazılmaz.
 *
 * Mevcut sistemler yeniden kullanılır (hiçbiri değiştirilmedi):
 * - negatif eşleşme / aksesuar sınıfı kural motoru (karar 0225, 0313-0315): `ruleplanFor` + `titleOutcome`
 *   (tür × aksesuar sınıfı ilişkisi, bağlamsal istisna, olumsuzluk, asıl ad, sorgu kipi);
 * - çok dilli parça/aksesuar ayrımı (karar 0273): `isPartOrAccessory`;
 * - istenen aksesuar sınıfı (rol uyumu mantığı, karar 0265): `classAtoms`.
 *
 * Ürünleri GENEL OLARAK YASAKLAMAZ: karar sorgunun türüne bağlıdır. "kulaklık kılıfı" arayan için kılıf ana ürün,
 * "kulaklık" arayan için kılıf ana ürün değildir. Kural motoru `on` kipinde çalışır (harici yüzey yenidir; eski
 * `off` kipi Türkçe aksesuarı hiç tanımaz: ölçüldü, `live-calibration.test.ts`). Bu bir ÜRÜN KARARIDIR
 * (ADR 0322): katalogda `SEARCH_RULES_MODE` ne olursa olsun harici ürünlere kural motoru uygulanır.
 */
import { isPartOrAccessory } from "../chat/accessory.ts";
import { titleOutcome } from "../search/rules/classify.ts";
import { B, classAtoms, E, typeAtoms } from "../search/rules/compile.ts";
import { currentRuleSnapshot, ruleplanFor } from "../search/rules/guard.ts";
import type { PlanOptions } from "../search/rules/plan.ts";
import { titleHead } from "../search/rules/title-head.ts";
import type { RuleSnapshot, TitleOutcome } from "../search/rules/types.ts";
import { foldForMatch } from "../search/text-match.ts";

export interface TitleFit {
  /** Kural motorunun kararı (sorgu planı + başlığın asıl adı). */
  outcome: TitleOutcome;
  /** Sorgu bir aksesuar/parça istiyor ("kulaklık kılıfı"): koruma kapalı, istenen sınıf aranır. */
  accessoryQuery: boolean;
  /** Aksesuar sorgusunda istenen sınıf başlıkta var mı; istenen sınıf bilinmiyorsa `null`. */
  requestedClassHit: boolean | null;
  /** Başlık, sorulan ürünün parça/aksesuarı (çok dilli genel ayrım). */
  partOrAccessory: boolean;
  /** Tür sözü tema/desen niteleyicisi olarak geçiyor ("Klavye Tasarımlı Yapboz"). */
  theme: boolean;
  /**
   * Üç durum (belirsiz ile kesinlikle ilgisiz AYRI):
   * - `main`: sorgunun hedeflediği ürün türünün kendisi (doğrulandı);
   * - `uncertain`: doğrulanamıyor. Aksesuar sorgusunda istenen sınıf bilinmiyor ("bebek arabası": kural setinde
   *   sınıf yok), başlık açıkça yasaklı da değil. ANA ÜRÜN SAYILMAZ ama "kesinlikle ilgisiz" de denilmez;
   * - `other`: kesinlikle ana ürün değil (kural motoru aşağı itti/dışladı, parça/aksesuar, tema, istenen sınıf yok).
   */
  certainty: "main" | "uncertain" | "other";
  /** `certainty === "main"`. */
  isMain: boolean;
  /** `conditional` kararında eleme eşiği (havuzdaki ana ürün sayısı); yoksa `null`. */
  minMainInPool: number | null;
  headType: string | null;
}

/**
 * Tür sözünün hemen ardından gelen tema/desen niteleyicisi: tür sözü ürünü değil TEMAYI anlatır
 * ("Klavye Tasarımlı Yapboz", "Klavye Temalı Puzzle"). Niteleyiciden SONRA tür sözü yine geçiyorsa baş isim
 * odur ("Retro Klavye Tasarımlı Mekanik Klavye") ve ana ürün sayılır.
 */
const THEME_MARKER =
  "(temali|tasarimli|desenli|baskili|figurlu|seklinde|konseptli|themed|shaped|printed|patterned)";

const themeCache = new Map<string, { marker: RegExp; device: RegExp } | null>();

function themePatterns(
  headType: string,
  snapshot: RuleSnapshot,
): { marker: RegExp; device: RegExp } | null {
  const key = `${snapshot.version}\u0000${headType}`;
  const cached = themeCache.get(key);
  if (cached !== undefined) return cached;
  const type = snapshot.types.find((t) => t.id === headType);
  const atoms = type ? [...new Set(typeAtoms(type))] : [];
  const patterns =
    atoms.length === 0
      ? null
      : {
          marker: new RegExp(`${B}(${atoms.join("|")})[^a-z0-9]+${THEME_MARKER}${E}`),
          device: new RegExp(`${B}(${atoms.join("|")})${E}`),
        };
  if (themeCache.size > 200) themeCache.clear();
  themeCache.set(key, patterns);
  return patterns;
}

export function isThemeWord(
  folded: string,
  headType: string | null,
  snapshot: RuleSnapshot,
): boolean {
  if (headType === null) return false;
  const patterns = themePatterns(headType, snapshot);
  if (!patterns) return false;
  const hit = patterns.marker.exec(folded);
  if (!hit) return false;
  // Niteleyiciden sonra tür sözü yine geçiyorsa baş isim odur.
  return !patterns.device.test(folded.slice(hit.index + hit[0].length));
}

/** "Aksesuarsız Kutu", "Kablosuz": -sız/-siz ekli parça sözü yokluk/özelliktir, parça değil. */
const NEGATED_PART =
  /(^|[^\p{L}])(aksesuar|kilif|kablo|adaptor|filtre|firca|aparat|sarj|koruyucu)\p{L}*?(siz|suz)(?![\p{L}])/gu;

function withoutNegatedParts(title: string): string {
  const folded = title
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("ı", "i");
  return folded.replace(NEGATED_PART, "$1");
}

export interface TitleFitOptions {
  /** Doğrulanmış IntentV2 rolü (karar 0197): accessory/part aksesuar kipidir. */
  role?: PlanOptions["role"];
}

export function assessTitleFit(
  queryText: string,
  title: string,
  options: TitleFitOptions = {},
): TitleFit {
  const snapshot = currentRuleSnapshot();
  const plan = ruleplanFor(queryText, options.role === undefined ? {} : { role: options.role });
  const outcome = titleOutcome(title, plan, snapshot);
  const accessoryQuery = plan.mode === "accessory";
  const folded = foldForMatch(title);

  let requestedClassHit: boolean | null = null;
  if (accessoryQuery && plan.requested.length > 0) {
    const atoms = [
      ...new Set(
        snapshot.classes
          .filter((c) => plan.requested.includes(c.id))
          .flatMap((c) => classAtoms(c, true)),
      ),
    ];
    if (atoms.length > 0)
      requestedClassHit = new RegExp(`${B}(${atoms.join("|")})${E}`).test(folded);
  }

  // Düzeltme B: parça/aksesuar tespiti başlığın ASIL ADI üzerinde (kural motorunun kullandığı `titleHead`):
  // "+" / "with" / "hediyeli" sonrası kutu içeriği ürünün kendisi değildir ("TV ... Askı Aparatı Hediyeli").
  const partOrAccessory = isPartOrAccessory(queryText, withoutNegatedParts(titleHead(title)));
  const theme = !accessoryQuery && isThemeWord(folded, plan.headType, snapshot);

  let certainty: TitleFit["certainty"];
  if (accessoryQuery) {
    if (outcome === "exclude" || requestedClassHit === false) certainty = "other";
    // Düzeltme C: istenen sınıf doğrulanamıyorsa ana ürün KABUL EDİLMEZ (belirsiz).
    else if (requestedClassHit === null) certainty = "uncertain";
    else certainty = "main";
  } else {
    certainty = outcome === "main" && !partOrAccessory && !theme ? "main" : "other";
  }

  return {
    outcome,
    accessoryQuery,
    requestedClassHit,
    partOrAccessory,
    theme,
    certainty,
    isMain: certainty === "main",
    minMainInPool: plan.minMainInPool,
    headType: plan.headType,
  };
}
