/**
 * Karar 0225: kural seti yonetimi gercek Postgres'te — yerlesik seti taslaga alma, duzenleme (iyimser kilit),
 * yayin (dogrulama, ozet, tek etkin surum), istek yolunun yeni surumu gormesi, geri alma, aday karari, sayaclar.
 */
import type { Database } from "@arilla/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BUILTIN_RULE_SNAPSHOT } from "../search/rules/builtin.ts";
import { titleOutcome } from "../search/rules/classify.ts";
import { currentRuleSnapshot, ruleplanFor, setCurrentRuleSnapshot } from "../search/rules/guard.ts";
import { planQuery } from "../search/rules/plan.ts";
import {
  countRulePlan,
  flushRuleCounters,
  resetRuleSync,
  syncRuleSnapshot,
} from "../search/rules/repository.ts";
import { getTestDb, withOwnerClient } from "../test-db.ts";
import { type AdminActor, AdminForbiddenError } from "./capabilities.ts";
import {
  activateRuleSet,
  addRuleSurface,
  decideRuleCandidate,
  getRuleAdminView,
  importBuiltinRules,
  previewRules,
  previewSnapshots,
  publishRuleSet,
  RuleAdminError,
  saveNegativeRule,
  setRuleSurfaceEnabled,
} from "./search-rules.ts";

const TABLES =
  "search_rule_day, search_rule_candidate, search_rule_set, search_negative_rule, search_rule_surface, search_rule_class, search_rule_type";

describe("kural seti yonetimi (gercek Postgres)", () => {
  let db: Database;
  const suffix = Date.now();
  let moderator: AdminActor;
  let user: AdminActor;

  beforeAll(async () => {
    db = getTestDb();
    [moderator, user] = await withOwnerClient(async (client) => {
      await client.query(`TRUNCATE ${TABLES}`);
      const mod = await client.query(
        "INSERT INTO app_user (email, role) VALUES ($1, 'moderator') RETURNING id",
        [`rules-mod-${suffix}@test.local`],
      );
      const usr = await client.query(
        "INSERT INTO app_user (email, role) VALUES ($1, 'user') RETURNING id",
        [`rules-user-${suffix}@test.local`],
      );
      return [
        { userId: Number(mod.rows[0].id), role: "moderator" as const },
        { userId: Number(usr.rows[0].id), role: "user" as const },
      ];
    });
  });

  afterAll(async () => {
    setCurrentRuleSnapshot(BUILTIN_RULE_SNAPSHOT);
    await withOwnerClient(async (client) => {
      await client.query(`TRUNCATE ${TABLES}`);
      await client.query("DELETE FROM admin_audit_event WHERE actor_user_id = ANY($1)", [
        [moderator.userId, user.userId],
      ]);
      await client.query("DELETE FROM app_user WHERE id = ANY($1)", [
        [moderator.userId, user.userId],
      ]);
    });
  });

  it("yetki: dictionary.write olmayan reddedilir", async () => {
    await expect(importBuiltinRules(db, user, { confirm: "yerlesik" })).rejects.toBeInstanceOf(
      AdminForbiddenError,
    );
  });

  it("bos taslak: gorunum hazir, etkin surum yok (yerlesik set)", async () => {
    const view = await getRuleAdminView(db);
    expect(view.schemaReady).toBe(true);
    expect(view.activeVersion).toBe(0);
    expect(view.draftChanged).toBe(false);
  });

  it("yerlesik seti taslaga alir; ikinci kez reddeder", async () => {
    await expect(importBuiltinRules(db, moderator, { confirm: "evet" })).rejects.toBeInstanceOf(
      RuleAdminError,
    );
    const counts = await importBuiltinRules(db, moderator, { confirm: "yerlesik" });
    expect(counts.rules).toBe(BUILTIN_RULE_SNAPSHOT.rules.length);
    const again = await importBuiltinRules(db, moderator, { confirm: "yerlesik" });
    expect(again).toEqual({ types: 0, classes: 0, surfaces: 0, rules: 0 });
    const view = await getRuleAdminView(db);
    expect(view.draftChanged).toBe(true);
    expect(view.draftIssues).toEqual([]);
  });

  it("yayin: surum 1 etkin, ozet ayni ise ikinci yayin reddedilir", async () => {
    const published = await publishRuleSet(db, moderator, { note: "ilk surum" });
    expect(published).toEqual({ version: 1, ruleCount: BUILTIN_RULE_SNAPSHOT.rules.length });
    await expect(publishRuleSet(db, moderator, {})).rejects.toMatchObject({ code: "unchanged" });
    resetRuleSync();
    await syncRuleSnapshot(db);
    expect(currentRuleSnapshot()).toMatchObject({ version: 1, source: "db" });
    // Yerlesik setle ayni icerik: plan ayni sonucu verir.
    expect(ruleplanFor("süpürge").ruleIds.length).toBeGreaterThan(0);
  });

  it("duzenleme: kosullu kural + yeni yuzey; iyimser kilit catisma verir", async () => {
    await saveNegativeRule(db, moderator, {
      typeId: "vacuum",
      classId: "dust_bag",
      behavior: "conditional_exclude",
      minMainInPool: 3,
    });
    const view = await getRuleAdminView(db);
    const rule = view.rules.find((r) => r.typeId === "vacuum" && r.classId === "dust_bag");
    expect(rule).toMatchObject({
      behavior: "conditional_exclude",
      minMainInPool: 3,
      rowVersion: 2,
    });
    await expect(
      saveNegativeRule(db, moderator, {
        typeId: "vacuum",
        classId: "dust_bag",
        behavior: "soft_penalty",
        rowVersion: 1,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      saveNegativeRule(db, moderator, {
        typeId: "vacuum",
        classId: "dust_bag",
        behavior: "conditional_exclude",
      }),
    ).rejects.toBeInstanceOf(RuleAdminError);
    const { id } = await addRuleSurface(db, moderator, {
      owner: "class",
      ownerId: "dust_bag",
      lang: "de",
      surface: "Staubbeutel",
      match: "word",
    });
    await expect(
      addRuleSurface(db, moderator, {
        owner: "class",
        ownerId: "dust_bag",
        lang: "de",
        surface: "staubbeutel",
        match: "word",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await setRuleSurfaceEnabled(db, moderator, { id, enabled: true });
    expect((await getRuleAdminView(db)).draftChanged).toBe(true);
  });

  it("yayin 2 ve istek yolu yeni kurali gorur; geri alma onceki surume doner", async () => {
    expect(await publishRuleSet(db, moderator, { note: "toz torbasi kosullu" })).toMatchObject({
      version: 2,
    });
    resetRuleSync();
    await syncRuleSnapshot(db);
    expect(currentRuleSnapshot().version).toBe(2);
    expect(ruleplanFor("süpürge").minMainInPool).toBe(3);
    const preview = previewRules(currentRuleSnapshot(), "süpürge", ["Staubbeutel 10 Stück"]);
    expect(preview.titles[0]?.outcome).toBe("conditional");

    await activateRuleSet(db, moderator, { version: 1, reason: "geri al" });
    resetRuleSync();
    await syncRuleSnapshot(db);
    expect(currentRuleSnapshot().version).toBe(1);
    expect(ruleplanFor("süpürge").minMainInPool).toBeNull();
    await expect(activateRuleSet(db, moderator, { version: 1 })).rejects.toMatchObject({
      code: "unchanged",
    });
    await expect(activateRuleSet(db, moderator, { version: 99 })).rejects.toMatchObject({
      code: "not_found",
    });
    // 0 = etkin surum yok: yerlesik set.
    await activateRuleSet(db, moderator, { version: 0 });
    resetRuleSync();
    await syncRuleSnapshot(db);
    expect(currentRuleSnapshot().version).toBe(0);
    const view = await getRuleAdminView(db);
    expect(view.versions.map((v) => v.state)).toEqual(["retired", "retired"]);
  });

  it("aday: kabul sinifa yuzey + kural ekler, ret yalniz durum", async () => {
    const [acceptId, rejectId] = await withOwnerClient(async (client) => {
      const ins = async (surface: string) =>
        Number(
          (
            await client.query(
              `INSERT INTO search_rule_candidate (type_id, class_id, lang, surface, stats, score, miner_version)
               VALUES ('perfume', 'sample', 'en', $1, '{"match":"stem"}', 0.9, 1) RETURNING id`,
              [surface],
            )
          ).rows[0].id,
        );
      return [await ins("decant"), await ins("gift")];
    });
    await decideRuleCandidate(db, moderator, { id: acceptId, decision: "accept" });
    await decideRuleCandidate(db, moderator, { id: rejectId, decision: "reject" });
    await expect(
      decideRuleCandidate(db, moderator, { id: rejectId, decision: "reject" }),
    ).rejects.toMatchObject({
      code: "conflict",
    });
    const view = await getRuleAdminView(db);
    expect(
      view.surfaces.some(
        (s) => s.classId === "sample" && s.surface === "decant" && s.source === "mined",
      ),
    ).toBe(true);
    expect(view.surfaces.some((s) => s.surface === "gift")).toBe(false);
    expect(view.candidates).toEqual([]);
  });

  it("sayaclar: plan sayaci gunluk tabloya eklenir, sorgu metni yazilmaz", async () => {
    countRulePlan(ruleplanFor("kılıf olmayan telefon"), "text");
    countRulePlan(ruleplanFor("kılıf olmayan telefon"), "text");
    expect(await flushRuleCounters(db, true)).toBeGreaterThan(0);
    const view = await getRuleAdminView(db);
    expect(view.counters.find((c) => c.outcome === "negated")?.n).toBe(2);
    const raw = await withOwnerClient(
      async (client) =>
        (await client.query("SELECT string_agg(rule_id || outcome, ' ') AS s FROM search_rule_day"))
          .rows[0].s,
    );
    expect(String(raw)).not.toContain("telefon");
  });
});

describe("yerlesik set yukseltmesi: ozellestirmeler korunur, geri alma calisir (karar 0413)", () => {
  let db: Database;
  const suffix = Date.now();
  let mod: AdminActor;
  const CASE_TITLE =
    "Tylers and Snowis Merch Glasses Case Sunglasses Storage Box Eyewear Container";

  beforeAll(async () => {
    db = getTestDb();
    mod = await withOwnerClient(async (client) => {
      await client.query(`TRUNCATE ${TABLES}`);
      const res = await client.query(
        "INSERT INTO app_user (email, role) VALUES ($1, 'moderator') RETURNING id",
        [`rules-upgrade-${suffix}@test.local`],
      );
      return { userId: Number(res.rows[0].id), role: "moderator" as const };
    });
  });

  afterAll(async () => {
    setCurrentRuleSnapshot(BUILTIN_RULE_SNAPSHOT);
    await withOwnerClient(async (client) => {
      await client.query(`TRUNCATE ${TABLES}`);
      await client.query("DELETE FROM admin_audit_event WHERE actor_user_id = $1", [mod.userId]);
      await client.query("DELETE FROM app_user WHERE id = $1", [mod.userId]);
    });
  });

  const sync = async () => {
    resetRuleSync();
    await syncRuleSnapshot(db);
  };

  it("eklemeli ice aktarma yalniz yeni satirlari getirir, panel duzenlemelerine dokunmaz; yayin ve geri alma", async () => {
    // 1) "Uretim" durumu: yerlesik set taslakta, gozluk satirlari YOK (eski yerlesik set), surum 1 yayinda.
    await importBuiltinRules(db, mod, { confirm: "yerlesik" });
    await withOwnerClient(async (client) => {
      await client.query("DELETE FROM search_negative_rule WHERE type_id = 'eyewear'");
      await client.query(
        "DELETE FROM search_rule_surface WHERE type_id = 'eyewear' OR class_id = 'eyewear_accessory'",
      );
      await client.query("DELETE FROM search_rule_class WHERE id = 'eyewear_accessory'");
      await client.query("DELETE FROM search_rule_type WHERE id = 'eyewear'");
    });

    // 2) Panelde ozellestirmeler: kosullu kural, yeni yuzey, yerlesik bir yuzeyi kapatma.
    await saveNegativeRule(db, mod, {
      typeId: "vacuum",
      classId: "dust_bag",
      behavior: "conditional_exclude",
      minMainInPool: 3,
    });
    const custom = await addRuleSurface(db, mod, {
      owner: "class",
      ownerId: "case",
      lang: "tr",
      surface: "koruyucu kabin",
      match: "word",
    });
    const before = await getRuleAdminView(db);
    const kartlik = before.surfaces.find((s) => s.classId === "case" && s.surface === "kartlik");
    expect(kartlik).toBeDefined();
    const kartlikId = (kartlik as { id: number }).id;
    await setRuleSurfaceEnabled(db, mod, { id: kartlikId, enabled: false });
    expect(
      await publishRuleSet(db, mod, { note: "uretim: gozluksuz yerlesik + ozellestirme" }),
    ).toMatchObject({ version: 1 });
    await sync();
    const v1 = currentRuleSnapshot();
    expect(v1.version).toBe(1);
    expect(v1.types.some((t) => t.id === "eyewear")).toBe(false);
    // Gozluk kurali yokken kilif basligi gozluk sorgusunda "ana urun" gorunur (sorunun kendisi).
    expect(titleOutcome(CASE_TITLE, planQuery("güneş gözlüğü", v1), v1)).toBe("main");

    // 3) Yeni yerlesik seti iceri almak neyi degistirir?
    const counts = await importBuiltinRules(db, mod, { confirm: "yerlesik" });
    const eyewear = BUILTIN_RULE_SNAPSHOT.types.find((t) => t.id === "eyewear");
    const eyewearClass = BUILTIN_RULE_SNAPSHOT.classes.find((c) => c.id === "eyewear_accessory");
    expect(counts).toEqual({
      types: 1,
      classes: 1,
      surfaces: (eyewear?.surfaces.length ?? 0) + (eyewearClass?.surfaces.length ?? 0),
      rules: 2,
    });

    // Ozellestirmeler aynen duruyor.
    const after = await getRuleAdminView(db);
    expect(
      after.rules.find((r) => r.typeId === "vacuum" && r.classId === "dust_bag"),
    ).toMatchObject({ behavior: "conditional_exclude", minMainInPool: 3 });
    expect(after.surfaces.find((s) => s.id === custom.id)).toMatchObject({
      surface: "koruyucu kabin",
      enabled: true,
    });
    expect(after.surfaces.find((s) => s.id === kartlikId)?.enabled).toBe(false);

    // Taslak ile etkin surum arasindaki FARK yalniz gozluk eklemeleridir.
    const { draft, active } = await previewSnapshots(db);
    expect(draft).not.toBeNull();
    const draftSnap = draft as NonNullable<typeof draft>;
    const ids = (list: readonly { id: string }[]) => new Set(list.map((x) => x.id));
    const only = (a: Set<string>, b: Set<string>) => [...a].filter((x) => !b.has(x)).sort();
    expect(only(ids(draftSnap.types), ids(active.types))).toEqual(["eyewear"]);
    expect(only(ids(draftSnap.classes), ids(active.classes))).toEqual(["eyewear_accessory"]);
    expect(only(ids(active.types), ids(draftSnap.types))).toEqual([]);
    const ruleKeys = (rules: readonly { typeId: string | null; classId: string }[]) =>
      new Set(rules.map((r) => `${r.typeId}:${r.classId}`));
    expect(only(ruleKeys(draftSnap.rules), ruleKeys(active.rules))).toEqual([
      "eyewear:case",
      "eyewear:eyewear_accessory",
    ]);
    expect(only(ruleKeys(active.rules), ruleKeys(draftSnap.rules))).toEqual([]);

    // 4) Yayin (surum 2): gozluk kurali etkin, ozellestirmeler canli.
    expect(await publishRuleSet(db, mod, { note: "gozluk turu" })).toMatchObject({ version: 2 });
    await sync();
    const v2 = currentRuleSnapshot();
    expect(v2.version).toBe(2);
    expect(titleOutcome(CASE_TITLE, planQuery("güneş gözlüğü", v2), v2)).toBe("exclude");
    expect(
      titleOutcome("Langdon Siyah Unisex Güneş Gözlüğü", planQuery("güneş gözlüğü", v2), v2),
    ).toBe("main");
    // Aksesuar sorgusu bozulmaz.
    expect(titleOutcome(CASE_TITLE, planQuery("gözlük kılıfı", v2), v2)).toBe("main");
    expect(ruleplanFor("süpürge").minMainInPool).toBe(3);

    // 5) Geri alma: surum 1 tek adimda geri gelir; gozluk kurali kalkar, ozellestirmeler surum 1'de durur.
    await activateRuleSet(db, mod, { version: 1, reason: "gozluk kurali geri al" });
    await sync();
    const back = currentRuleSnapshot();
    expect(back.version).toBe(1);
    expect(titleOutcome(CASE_TITLE, planQuery("güneş gözlüğü", back), back)).toBe("main");
    expect(ruleplanFor("süpürge").minMainInPool).toBe(3);
  });
});
