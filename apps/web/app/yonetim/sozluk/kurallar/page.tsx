import {
  ACCESSORY_KINDS,
  getRuleAdminView,
  previewRules,
  previewSnapshots,
  RULE_BEHAVIORS,
  RULE_LANGS,
  type RuleBehavior,
  type RulePreview,
  SURFACE_MATCHES,
  searchRulesMode,
} from "@arilla/core";
import { getDatabase } from "@arilla/db";
import Link from "next/link";
import { requireCapability } from "../../../lib/dal.ts";
import styles from "../../admin.module.css";
import { KeyValues, Notice, PageHeader, Panel } from "../../admin-ui.tsx";
import { formatDateOrDash } from "../../format.ts";
import { TableScroll } from "../../table-scroll-client.tsx";
import {
  activateRuleSetAction,
  addRuleSurfaceAction,
  decideRuleCandidateAction,
  importBuiltinRulesAction,
  publishRuleSetAction,
  saveNegativeRuleAction,
  saveRuleClassAction,
  saveRuleTypeAction,
  toggleRuleSurfaceAction,
} from "./actions.ts";

const BEHAVIOR_LABELS: Record<RuleBehavior, string> = {
  soft_penalty: "Kademe (aşağı it)",
  conditional_exclude: "Koşullu eleme",
  hard_exclude: "Kesin eleme",
};

const OUTCOME_LABELS: Record<string, string> = {
  main: "Ana ürün",
  demote: "Kademe",
  conditional: "Koşullu eleme adayı",
  exclude: "Elenir",
};

interface KurallarSearchParams {
  ok?: string;
  hata?: string;
  q?: string;
  basliklar?: string;
}

function PlanSummary({ label, preview }: { label: string; preview: RulePreview }) {
  const { plan } = preview;
  return (
    <div>
      <h3 className={styles.s2StepTitle}>{label}</h3>
      <KeyValues
        items={[
          ["Kip", plan.mode === "main" ? "Ana ürün araması" : "Aksesuar/parça isteği (kademe yok)"],
          ["Baş tür", plan.headType ?? "—"],
          ["İstenen sınıf", plan.requested.join(", ") || "—"],
          ["Olumsuzlanan (elenir)", plan.negated.join(", ") || "—"],
          ["Özellik sözü", plan.feature.join(", ") || "—"],
          ["Uygulanan kural", String(plan.ruleIds.length)],
          ["Koşullu eşik", plan.minMainInPool === null ? "—" : String(plan.minMainInPool)],
        ]}
      />
      {preview.titles.length > 0 ? (
        <TableScroll>
          <table className={styles.table}>
            <caption className={styles.srOnly}>Önizleme başlıkları</caption>
            <thead>
              <tr>
                <th scope="col">Başlık</th>
                <th scope="col">Sonuç</th>
              </tr>
            </thead>
            <tbody>
              {preview.titles.map((t) => (
                <tr key={t.title}>
                  <td>{t.title}</td>
                  <td>{OUTCOME_LABELS[t.outcome] ?? t.outcome}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
    </div>
  );
}

/**
 * Karar 0225: negatif eşleşme kural seti. Taslak düzenleme aramayı ETKİLEMEZ; yalnız "Yayınla" yeni bir
 * sürüm üretir. Geri alma önceki sürümü (ya da yerleşik seti) etkinleştirir. Önizleme modelsizdir ve
 * katalog sorgusu çalıştırmaz.
 */
export default async function SearchRulesPage({
  searchParams,
}: {
  searchParams: Promise<KurallarSearchParams>;
}) {
  await requireCapability("dictionary.write");
  const { ok, hata, q, basliklar } = await searchParams;
  const db = getDatabase();
  const [view, snapshots] = await Promise.all([getRuleAdminView(db), previewSnapshots(db)]);
  const query = typeof q === "string" ? q.trim().slice(0, 200) : "";
  const titles =
    typeof basliklar === "string"
      ? basliklar
          .split("\n")
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 20)
      : [];
  const activePreview = query ? previewRules(snapshots.active, query, titles) : null;
  const draftPreview =
    query && snapshots.draft ? previewRules(snapshots.draft, query, titles) : null;
  const mode = searchRulesMode();
  const surfacesOf = (key: "typeId" | "classId", id: string) =>
    view.surfaces.filter((s) => s[key] === id);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Negatif eşleşme kuralları"
        description="Ürün türü × aksesuar sınıfı kuralları (karar 0225). Taslak değişikliği aramayı etkilemez; yayınlanan sürüm en geç 30 sn içinde etkin olur."
        actions={<Link href="/yonetim/sozluk">Sözlüğe dön</Link>}
      />
      {ok ? <Notice tone="success">{ok}</Notice> : null}
      {hata ? <Notice tone="error">{hata}</Notice> : null}
      {!view.schemaReady ? (
        <Notice tone="warning" title="Migration 0122 uygulanmamış">
          Kural tabloları yok; arama koddaki yerleşik seti kullanır.
        </Notice>
      ) : null}

      <Panel id="durum" title="Durum">
        <KeyValues
          items={[
            ["SEARCH_RULES_MODE", mode === "on" ? "on (kurallar aramada)" : mode],
            [
              "Etkin sürüm",
              view.activeVersion === 0 ? "yerleşik set (sürüm 0)" : `sürüm ${view.activeVersion}`,
            ],
            [
              "Taslak",
              view.draftChanged ? "yayınlanmamış değişiklik var" : "etkin sürümle aynı ya da boş",
            ],
            [
              "Taslak sorunları",
              view.draftIssues.length === 0 ? "yok" : view.draftIssues.slice(0, 5).join("; "),
            ],
          ]}
        />
      </Panel>

      <Panel
        id="onizleme"
        title="Önizleme"
        description="Sorgu planı ve örnek başlıkların sonucu; model ve katalog sorgusu yok."
      >
        <form className={styles.filters} method="get">
          <label className={styles.filterField}>
            <span className={styles.filterLabel}>Sorgu</span>
            <input name="q" defaultValue={query} maxLength={200} />
          </label>
          <label className={styles.filterField}>
            <span className={styles.filterLabel}>
              Örnek başlıklar (satır başına bir, en çok 20)
            </span>
            <textarea name="basliklar" rows={4} cols={60} defaultValue={titles.join("\n")} />
          </label>
          <button type="submit">Önizle</button>
        </form>
        {activePreview ? <PlanSummary label="Etkin sürüm" preview={activePreview} /> : null}
        {draftPreview ? <PlanSummary label="Taslak" preview={draftPreview} /> : null}
      </Panel>

      {view.schemaReady ? (
        <Panel id="ice-aktar" title="Yerleşik seti taslağa al (yalnız eksikler eklenir)">
          <form action={importBuiltinRulesAction} className={styles.filters}>
            <label className={styles.filterField}>
              <span className={styles.filterLabel}>Onay ("yerlesik")</span>
              <input name="confirm" required />
            </label>
            <button type="submit">Yerleşik seti taslağa al</button>
          </form>
        </Panel>
      ) : null}

      <Panel id="surumler" title="Yayın ve sürümler">
        <form action={publishRuleSetAction} className={styles.filters}>
          <label className={styles.filterField}>
            <span className={styles.filterLabel}>Not</span>
            <input name="note" maxLength={500} />
          </label>
          <label className={styles.filterField}>
            <span className={styles.filterLabel}>Onay ("yayinla")</span>
            <input name="confirm" required />
          </label>
          <button type="submit" disabled={!view.draftChanged || view.draftIssues.length > 0}>
            Taslağı yayınla
          </button>
        </form>
        <TableScroll>
          <table className={styles.table}>
            <caption className={styles.srOnly}>Yayın ve sürümler</caption>
            <thead>
              <tr>
                <th scope="col">Sürüm</th>
                <th scope="col">Durum</th>
                <th scope="col" className={styles.num}>
                  Kural
                </th>
                <th scope="col">Yayın</th>
                <th scope="col">Not</th>
                <th scope="col">Eylem</th>
              </tr>
            </thead>
            <tbody>
              {view.versions.map((v) => (
                <tr key={v.version}>
                  <td className={styles.mono}>{v.version}</td>
                  <td>{v.state === "active" ? "Etkin" : "Geçmiş"}</td>
                  <td className={styles.num}>{v.ruleCount}</td>
                  <td>{formatDateOrDash(v.publishedAt)}</td>
                  <td>{v.note ?? "—"}</td>
                  <td>
                    {v.state === "active" ? null : (
                      <form action={activateRuleSetAction}>
                        <input type="hidden" name="version" value={v.version} />
                        <button type="submit">Bu sürüme dön</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        {view.activeVersion !== 0 ? (
          <form action={activateRuleSetAction} className={styles.filters}>
            <input type="hidden" name="version" value={0} />
            <button type="submit">Yerleşik sete dön (sürüm 0)</button>
          </form>
        ) : null}
      </Panel>

      <Panel id="kurallar" title="Kurallar (tür × sınıf)" flush>
        <TableScroll>
          <table className={styles.table}>
            <caption className={styles.srOnly}>Kurallar, tür ve sınıfa göre</caption>
            <thead>
              <tr>
                <th scope="col">Tür</th>
                <th scope="col">Sınıf</th>
                <th scope="col">Davranış</th>
                <th scope="col">Kaynak</th>
                <th scope="col">Durum</th>
              </tr>
            </thead>
            <tbody>
              {view.rules.map((r) => (
                <tr key={r.id}>
                  <td>{r.typeId ?? "Tümü (global)"}</td>
                  <td>{r.classId}</td>
                  <td>
                    <form action={saveNegativeRuleAction} className={styles.s2Actions}>
                      <input type="hidden" name="typeId" value={r.typeId ?? "*"} />
                      <input type="hidden" name="classId" value={r.classId} />
                      <input type="hidden" name="rowVersion" value={r.rowVersion} />
                      <input type="hidden" name="enabled" value={r.enabled ? "on" : "off"} />
                      <select name="behavior" defaultValue={r.behavior} aria-label="Davranış">
                        {RULE_BEHAVIORS.map((b) => (
                          <option key={b} value={b}>
                            {BEHAVIOR_LABELS[b]}
                          </option>
                        ))}
                      </select>
                      <input
                        name="minMainInPool"
                        type="number"
                        min={1}
                        max={100}
                        defaultValue={r.minMainInPool ?? ""}
                        aria-label="Koşullu eşik"
                        style={{ width: "5em" }}
                      />
                      <button type="submit">Kaydet</button>
                    </form>
                  </td>
                  <td>{r.source}</td>
                  <td>
                    <form action={saveNegativeRuleAction}>
                      <input type="hidden" name="typeId" value={r.typeId ?? "*"} />
                      <input type="hidden" name="classId" value={r.classId} />
                      <input type="hidden" name="behavior" value={r.behavior} />
                      <input type="hidden" name="minMainInPool" value={r.minMainInPool ?? ""} />
                      <input type="hidden" name="rowVersion" value={r.rowVersion} />
                      <input type="hidden" name="enabled" value={r.enabled ? "off" : "on"} />
                      <button type="submit">{r.enabled ? "Etkin · kapat" : "Kapalı · aç"}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <form action={saveNegativeRuleAction} className={styles.filters}>
          <select name="typeId" aria-label="Tür" defaultValue="*">
            <option value="*">Tümü (global)</option>
            {view.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.id}
              </option>
            ))}
          </select>
          <select name="classId" aria-label="Sınıf">
            {view.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id}
              </option>
            ))}
          </select>
          <select name="behavior" aria-label="Davranış" defaultValue="soft_penalty">
            {RULE_BEHAVIORS.map((b) => (
              <option key={b} value={b}>
                {BEHAVIOR_LABELS[b]}
              </option>
            ))}
          </select>
          <input
            name="minMainInPool"
            type="number"
            min={1}
            max={100}
            placeholder="eşik"
            aria-label="Koşullu eşik"
          />
          <button type="submit">Kural ekle</button>
        </form>
      </Panel>

      <Panel id="siniflar" title="Aksesuar sınıfları ve yüzeyleri" flush>
        <SurfaceTable
          owners={view.classes.map((c) => ({ id: c.id, detail: c.kind, enabled: c.enabled }))}
          owner="class"
          surfacesOf={(id) => surfacesOf("classId", id)}
        />
        <form action={saveRuleClassAction} className={styles.filters}>
          <input name="id" placeholder="yeni_sinif" aria-label="Sınıf kimliği" required />
          <select name="kind" aria-label="Sınıf türü">
            {ACCESSORY_KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <button type="submit">Sınıf ekle</button>
        </form>
      </Panel>

      <Panel id="turler" title="Ürün türleri ve yüzeyleri" flush>
        <SurfaceTable
          owners={view.types.map((t) => ({ id: t.id, detail: "", enabled: t.enabled }))}
          owner="type"
          surfacesOf={(id) => surfacesOf("typeId", id)}
        />
        <form action={saveRuleTypeAction} className={styles.filters}>
          <input name="id" placeholder="yeni_tur" aria-label="Tür kimliği" required />
          <button type="submit">Tür ekle</button>
        </form>
      </Panel>

      <Panel
        id="adaylar"
        title="Kural adayları"
        description="Python madencilik işinin önerileri (destek, uyumluluk işareti kaldıracı, fiyat oranı). Kabul taslağa yüzey ve yumuşak kural ekler."
      >
        {view.candidates.length === 0 ? (
          <p className={styles.muted}>Bekleyen aday yok.</p>
        ) : (
          <TableScroll>
            <table className={styles.table}>
              <caption className={styles.srOnly}>Kural adayları</caption>
              <thead>
                <tr>
                  <th scope="col">Tür</th>
                  <th scope="col">Yüzey</th>
                  <th scope="col">Dil</th>
                  <th scope="col" className={styles.num}>
                    Skor
                  </th>
                  <th scope="col">Kanıt</th>
                  <th scope="col">Karar</th>
                </tr>
              </thead>
              <tbody>
                {view.candidates.map((c) => (
                  <tr key={c.id}>
                    <td>{c.typeId}</td>
                    <td className={styles.mono}>{c.surface}</td>
                    <td>{c.lang}</td>
                    <td className={styles.num}>{c.score.toFixed(2)}</td>
                    <td className={styles.meta}>{JSON.stringify(c.stats).slice(0, 160)}</td>
                    <td>
                      <form action={decideRuleCandidateAction} className={styles.s2Actions}>
                        <input type="hidden" name="id" value={c.id} />
                        <select name="classId" defaultValue={c.classId ?? ""} aria-label="Sınıf">
                          <option value="">Sınıf seç</option>
                          {view.classes.map((k) => (
                            <option key={k.id} value={k.id}>
                              {k.id}
                            </option>
                          ))}
                        </select>
                        <button type="submit" name="decision" value="accept">
                          Kabul
                        </button>
                        <button type="submit" name="decision" value="reject">
                          Ret
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      <Panel
        id="sayaclar"
        title="Son 7 gün"
        description="Kural başına sayaç (sorgu metni saklanmaz)."
      >
        {view.counters.length === 0 ? (
          <p className={styles.muted}>Sayaç yok (SEARCH_RULES_MODE kapalı olabilir).</p>
        ) : (
          <TableScroll>
            <table className={styles.table}>
              <caption className={styles.srOnly}>Kural sonuçları, son 7 gün</caption>
              <thead>
                <tr>
                  <th scope="col">Kural</th>
                  <th scope="col">Yol</th>
                  <th scope="col">Sonuç</th>
                  <th scope="col" className={styles.num}>
                    Sayı
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.counters.map((c) => (
                  <tr key={`${c.ruleId}|${c.path}|${c.outcome}`}>
                    <td className={styles.mono}>{c.ruleId || "plan"}</td>
                    <td>{c.path}</td>
                    <td>{c.outcome}</td>
                    <td className={styles.num}>{c.n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>
    </div>
  );
}

function SurfaceTable({
  owners,
  owner,
  surfacesOf,
}: {
  owners: { id: string; detail: string; enabled: boolean }[];
  owner: "type" | "class";
  surfacesOf: (id: string) => {
    id: number;
    lang: string;
    surface: string;
    match: string;
    strength: string;
    enabled: boolean;
  }[];
}) {
  return (
    <TableScroll>
      <table className={styles.table}>
        <caption className={styles.srOnly}>
          {owner === "type" ? "Ürün türleri ve yüzeyleri" : "Aksesuar sınıfları ve yüzeyleri"}
        </caption>
        <thead>
          <tr>
            <th scope="col">{owner === "type" ? "Tür" : "Sınıf"}</th>
            <th scope="col">Yüzeyler</th>
            <th scope="col">Yüzey ekle</th>
          </tr>
        </thead>
        <tbody>
          {owners.map((o) => (
            <tr key={o.id}>
              <td>
                <span className={styles.mono}>{o.id}</span>
                {o.detail ? <span className={styles.meta}>{` · ${o.detail}`}</span> : null}
                {o.enabled ? null : <span className={styles.meta}> · kapalı</span>}
              </td>
              <td>
                <ul className={styles.s2Chips}>
                  {surfacesOf(o.id).map((s) => (
                    <li key={s.id} className={styles.s2Chip}>
                      <form action={toggleRuleSurfaceAction}>
                        <input type="hidden" name="id" value={s.id} />
                        <input type="hidden" name="enabled" value={s.enabled ? "off" : "on"} />
                        <button type="submit" title={s.enabled ? "Kapat" : "Aç"}>
                          {`${s.surface} (${s.lang}, ${s.match}${owner === "class" ? `, ${s.strength}` : ""})${s.enabled ? "" : " · kapalı"}`}
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              </td>
              <td>
                <form action={addRuleSurfaceAction} className={styles.s2Actions}>
                  <input type="hidden" name="owner" value={owner} />
                  <input type="hidden" name="ownerId" value={o.id} />
                  <input
                    name="surface"
                    placeholder="yüzey"
                    aria-label="Yüzey"
                    required
                    maxLength={60}
                  />
                  <select name="lang" aria-label="Dil">
                    {RULE_LANGS.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <select name="match" aria-label="Eşleşme" defaultValue="stem">
                    {SURFACE_MATCHES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  {owner === "class" ? (
                    <select name="strength" aria-label="Güç" defaultValue="weak">
                      <option value="weak">weak (yalnız tür bağlamı)</option>
                      <option value="strong">strong (her türde)</option>
                    </select>
                  ) : null}
                  <button type="submit">Ekle</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}
