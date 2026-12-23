/**
 * Aksesuar sorgusunda ana urun / paket icerigi ayrimi (karar 0265). Saf desenler; model ve veri yok.
 *
 * Sorgu bir aksesuar sinifi ister ("laptop cantasi", "telefon kilifi", "supurge filtresi") ama
 * "Dizustu Bilgisayar + Canta" gibi bir CIHAZ basligi sinif sozunu paketle gecirir; "Air Duster For
 * Keyboard Laptop" gibi bir baska urun de sinif sozunu "icin" hedefi olarak gecirir. Sozlusel alaka ikisine
 * de 1,0 verdigi icin guven/stok/fiyat belirler. Burada alaka su carpanlarla duzeltilir:
 *  - paket: sinif sozu bir paket isaretinden ("+", "&", " - ", "with", "hediyeli") hemen sonra geliyor,
 *    isaretten onceki metinde cihaz sozu var, sinif sozu yok -> x0,5;
 *  - hedef: sinif sozu yalniz Ingilizce/Almanca "for"/"fur" sonrasi geciyor ve oncesinde baska bir urun
 *    sozu var -> x0,8 ("for" ile baslayan "For Dell Laptop Keyboard" gercek urundur, dokunulmaz).
 * Turkce "icin" bilerek isaret degil: "iPhone 15 icin Kilif" gercek kilifin dogal yazimidir.
 * Desen POSIX ERE ve JS ortak alt kumesidir (PostgreSQL `~`/`substring` ve `RegExp`); SQL ikizi
 * `roleFitExpr`, parite `role-fit.integration.test.ts`te sinanir.
 */
import { type SQL, sql } from "drizzle-orm";
import { foldedTitleExpr, foldForMatch } from "../text-match.ts";
import { B, classAtoms, E, typeAtoms } from "./compile.ts";
import { searchRoleFitMode } from "./config.ts";
import type { QueryRulePlan, RuleSnapshot } from "./types.ts";

export const ROLE_FIT_BUNDLE = 0.5;
export const ROLE_FIT_TARGET = 0.8;

/** Paket isareti: "+", "&", " - ", "with", "hediyeli" ("Fhd+" gibi ekran kodlarinda "+" ilk isaret olabilir). */
const BUNDLE_MARKER = `([+]|( [-&] )|${B}(with|hediyeli|hediye)${E})`;
const TARGET_LEAD = `^(.*?)${B}(for|fur)${E}`;

export interface RoleFitPatterns {
  bundleLead: string;
  targetLead: string;
  device: string;
  cls: string;
}

/** Plan aksesuar kipinde, sinif istiyor ve bas tur biliniyorsa desenler; degilse null (carpan yok). */
export function roleFitPatterns(
  plan: QueryRulePlan,
  snapshot: RuleSnapshot,
  env: Readonly<Record<string, string | undefined>> = process.env,
): RoleFitPatterns | null {
  if (searchRoleFitMode(env) !== "on") return null;
  if (plan.mode !== "accessory" || plan.requested.length === 0 || plan.headType === null) {
    return null;
  }
  const type = snapshot.types.find((t) => t.id === plan.headType);
  if (!type) return null;
  const classes = snapshot.classes.filter((c) => plan.requested.includes(c.id));
  const atoms = [...new Set(classes.flatMap((c) => classAtoms(c, true)))];
  const device = [...new Set(typeAtoms(type))];
  if (atoms.length === 0 || device.length === 0) return null;
  const cls = `${B}(${atoms.join("|")})${E}`;
  return {
    // Sinif sozunden en fazla iki belirtec once gelen SON isaret; ilk grup isaretten onceki metin.
    bundleLead: `^(.*)${BUNDLE_MARKER}[^a-z0-9]*([a-z0-9]+[^a-z0-9]+){0,2}(${atoms.join("|")})${E}`,
    targetLead: TARGET_LEAD,
    device: `${B}(${device.join("|")})${E}`,
    cls,
  };
}

/** TS: baslik icin alaka carpani (1, 0,8 ya da 0,5). */
export function roleFit(title: string, p: RoleFitPatterns): number {
  const f = foldForMatch(title);
  const hasClass = new RegExp(p.cls).test(f);
  if (!hasClass) return 1;
  const bundle = new RegExp(p.bundleLead).exec(f);
  if (bundle) {
    const lead = bundle[1] ?? "";
    if (new RegExp(p.device).test(lead) && !new RegExp(p.cls).test(lead)) return ROLE_FIT_BUNDLE;
  }
  const target = new RegExp(p.targetLead).exec(f);
  if (target) {
    const lead = target[1] ?? "";
    if (/[a-z0-9]/.test(lead) && !new RegExp(p.cls).test(lead)) return ROLE_FIT_TARGET;
  }
  return 1;
}

/** SQL ikizi (`p.title` uzerinde); `roleFit` ile ayni karar. */
export function roleFitExpr(p: RoleFitPatterns): SQL {
  const f = foldedTitleExpr(sql`p.title`);
  return sql`(SELECT (CASE
      WHEN x.f !~ ${p.cls}::text THEN 1.0
      WHEN x.bl IS NOT NULL AND x.bl ~ ${p.device}::text AND x.bl !~ ${p.cls}::text THEN ${ROLE_FIT_BUNDLE}
      WHEN x.tl IS NOT NULL AND x.tl ~ '[a-z0-9]' AND x.tl !~ ${p.cls}::text THEN ${ROLE_FIT_TARGET}
      ELSE 1.0 END)::double precision
    FROM (SELECT ${f} AS f) y
    CROSS JOIN LATERAL (SELECT y.f AS f,
      substring(y.f from ${p.bundleLead}::text) AS bl,
      substring(y.f from ${p.targetLead}::text) AS tl) x)`;
}
