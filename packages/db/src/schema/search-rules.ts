/** 0122 karsiligi: negatif eslesme kural seti (docs/decisions/0225). */
import {
  bigint,
  boolean,
  date,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export type SearchRuleLang = "tr" | "en" | "de";
export type SearchRuleSurfaceMatch = "word" | "stem" | "suffix";
export type SearchRuleSurfaceStrength = "strong" | "weak";
export type SearchRuleSource = "builtin" | "manual" | "mined";
export type SearchRuleClassKind =
  | "accessory"
  | "part"
  | "consumable"
  | "sample"
  | "empty_container"
  | "cover";
export type SearchRuleBehavior = "soft_penalty" | "conditional_exclude" | "hard_exclude";

/** Taslak: urun turu. */
export const searchRuleType = pgTable("search_rule_type", {
  id: text("id").primaryKey(),
  enabled: boolean("enabled").notNull().default(true),
  note: text("note"),
  rowVersion: integer("row_version").notNull().default(1),
  updatedBy: bigint("updated_by", { mode: "number" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Taslak: evrensel aksesuar sinifi. */
export const searchRuleClass = pgTable("search_rule_class", {
  id: text("id").primaryKey(),
  kind: text("kind").$type<SearchRuleClassKind>().notNull(),
  enabled: boolean("enabled").notNull().default(true),
  note: text("note"),
  rowVersion: integer("row_version").notNull().default(1),
  updatedBy: bigint("updated_by", { mode: "number" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Taslak: tur ya da sinif yuzeyi (katlanmis). */
export const searchRuleSurface = pgTable("search_rule_surface", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  typeId: text("type_id"),
  classId: text("class_id"),
  lang: text("lang").$type<SearchRuleLang>().notNull(),
  surface: text("surface").notNull(),
  match: text("match").$type<SearchRuleSurfaceMatch>().notNull(),
  strength: text("strength").$type<SearchRuleSurfaceStrength>().notNull().default("weak"),
  enabled: boolean("enabled").notNull().default(true),
  source: text("source").$type<SearchRuleSource>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Taslak: tur x sinif kurali (typeId null = global). */
export const searchNegativeRule = pgTable("search_negative_rule", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  typeId: text("type_id"),
  classId: text("class_id").notNull(),
  behavior: text("behavior").$type<SearchRuleBehavior>().notNull(),
  minMainInPool: smallint("min_main_in_pool"),
  enabled: boolean("enabled").notNull().default(true),
  source: text("source").$type<SearchRuleSource>().notNull(),
  evidence: jsonb("evidence").$type<Record<string, unknown>>(),
  rowVersion: integer("row_version").notNull().default(1),
  updatedBy: bigint("updated_by", { mode: "number" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Yayinlanmis, derlenmis surum; istek yolu yalniz `active` satiri okur. */
export const searchRuleSet = pgTable("search_rule_set", {
  version: integer("version").primaryKey(),
  state: text("state").$type<"active" | "retired">().notNull(),
  compiled: jsonb("compiled").$type<Record<string, unknown>>().notNull(),
  contentHash: text("content_hash").notNull(),
  ruleCount: integer("rule_count").notNull(),
  publishedBy: bigint("published_by", { mode: "number" }),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
  note: text("note"),
});

/** Python madencilik isinin onerileri. */
export const searchRuleCandidate = pgTable("search_rule_candidate", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  typeId: text("type_id").notNull(),
  classId: text("class_id"),
  lang: text("lang").$type<SearchRuleLang>().notNull(),
  surface: text("surface").notNull(),
  stats: jsonb("stats").$type<Record<string, unknown>>().notNull(),
  score: real("score").notNull(),
  status: text("status")
    .$type<"proposed" | "accepted" | "rejected" | "stale">()
    .notNull()
    .default("proposed"),
  minerVersion: smallint("miner_version").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  decidedBy: bigint("decided_by", { mode: "number" }),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
});

/** Urun basina rol (yalniz rol > 0; yokluk = ana urun). Python toplu isi yazar. */
export const productSearchRole = pgTable("product_search_role", {
  productId: bigint("product_id", { mode: "number" }).primaryKey(),
  role: smallint("role").notNull(),
  hostType: text("host_type"),
  classId: text("class_id"),
  confidence: smallint("confidence").notNull(),
  ruleSetVersion: integer("rule_set_version").notNull(),
  computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Kural basina gunluk sayac (sorgu metni yok). */
export const searchRuleDay = pgTable(
  "search_rule_day",
  {
    day: date("day", { mode: "string" }).notNull(),
    ruleSetVersion: integer("rule_set_version").notNull(),
    ruleId: text("rule_id").notNull().default(""),
    path: text("path").$type<"text" | "semantic" | "hybrid" | "shadow">().notNull(),
    outcome: text("outcome").notNull(),
    n: bigint("n", { mode: "number" }).notNull().default(0),
  },
  (table) => [
    primaryKey({
      columns: [table.day, table.ruleSetVersion, table.ruleId, table.path, table.outcome],
    }),
  ],
);
