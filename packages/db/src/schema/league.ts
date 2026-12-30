/** 0166_account_leagues.sql karsiligi (docs/decisions/0381). Kisitlar migration'dadir. */
import {
  bigint,
  boolean,
  date,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export type LeagueEventKind = "research" | "save" | "alert" | "compare";
export type LeagueSlot = "research_1" | "research_2" | "action";
export type LeagueWeekOutcome = "promoted" | "held" | "demoted" | "exempt";

const id = (name: string) => bigint(name, { mode: "number" });
const at = (name: string) => timestamp(name, { withTimezone: true });

export const leagueMember = pgTable("league_member", {
  userId: id("user_id").primaryKey(),
  joinedAt: at("joined_at").notNull(),
  league: smallint("league").notNull().default(0),
  bestLeague: smallint("best_league").notNull().default(0),
  seenWeek: date("seen_week"),
  reconciledAt: at("reconciled_at"),
  settledKey: text("settled_key"),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const leagueComparison = pgTable("league_comparison", {
  id: id("id").generatedAlwaysAsIdentity().primaryKey(),
  userId: id("user_id").notNull(),
  productIds: id("product_ids").array().notNull(),
  day: date("day").notNull(),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const leagueEvent = pgTable("league_event", {
  id: id("id").generatedAlwaysAsIdentity().primaryKey(),
  userId: id("user_id").notNull(),
  kind: text("kind").$type<LeagueEventKind>().notNull(),
  sourceKey: text("source_key").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  productIds: id("product_ids").array().notNull().default([]),
  counted: boolean("counted").notNull().default(true),
  slot: text("slot").$type<LeagueSlot>(),
  lp: smallint("lp").notNull(),
  occurredAt: at("occurred_at").notNull(),
  flavor: text("flavor").$type<"text" | "image" | "link">(),
  day: date("day").notNull(),
  weekStart: date("week_start").notNull(),
  rulesVersion: smallint("rules_version").notNull(),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const leagueWeek = pgTable(
  "league_week",
  {
    userId: id("user_id").notNull(),
    weekStart: date("week_start").notNull(),
    leagueBefore: smallint("league_before").notNull(),
    leagueAfter: smallint("league_after").notNull(),
    lp: smallint("lp").notNull(),
    activeDays: smallint("active_days").notNull(),
    keepLp: smallint("keep_lp").notNull(),
    promoteLp: smallint("promote_lp"),
    promoteDays: smallint("promote_days"),
    outcome: text("outcome").$type<LeagueWeekOutcome>().notNull(),
    peak: boolean("peak").notNull().default(false),
    rulesVersion: smallint("rules_version").notNull(),
    revision: integer("revision").notNull().default(1),
    settledAt: at("settled_at").notNull().defaultNow(),
  },
  (table) => ({ pk: primaryKey({ columns: [table.userId, table.weekStart] }) }),
);

export const leagueBadge = pgTable(
  "league_badge",
  {
    userId: id("user_id").notNull(),
    league: smallint("league").notNull(),
    reachedAt: at("reached_at").notNull(),
  },
  (table) => ({ pk: primaryKey({ columns: [table.userId, table.league] }) }),
);

export const mpMember = pgTable("mp_member", {
  userId: id("user_id").primaryKey(),
  joinedAt: at("joined_at").notNull(),
  syncedAt: at("synced_at"),
  seenLedger: id("seen_ledger").notNull().default(0),
});

export const mpLedger = pgTable("mp_ledger", {
  id: id("id").generatedAlwaysAsIdentity().primaryKey(),
  userId: id("user_id").notNull(),
  awardKey: text("award_key").notNull(),
  category: text("category").notNull(),
  amount: integer("amount").notNull(),
  day: date("day").notNull(),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const mpAchievement = pgTable(
  "mp_achievement",
  {
    userId: id("user_id").notNull(),
    key: text("key").notNull(),
    unlockedAt: at("unlocked_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.key] })],
);
