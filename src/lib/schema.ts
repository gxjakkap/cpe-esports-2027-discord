// Only `drizzle-orm/sqlite-core` here, so tests under Node can import the schema. The bun:sqlite
// driver lives in db.ts. Design: docs/feature/4-drizzle-schema/plan.md#tables.
import { sql } from "drizzle-orm";
import { check, integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

export const settings = sqliteTable("settings", {
  key: text().primaryKey(),
  value: text().notNull(),
});

export const games = sqliteTable("games", {
  // Autoincrement so ids are never reused: emojis in nicknames are ordered by creation.
  id: integer().primaryKey({ autoIncrement: true }),
  slug: text().notNull().unique(),
  name: text().notNull(),
  emoji: text().notNull().unique(),
  roleId: text().notNull(),
  roleOwned: integer({ mode: "boolean" }).notNull(),
  managerRoleId: text().notNull(),
});

export const gameCategories = sqliteTable(
  "game_categories",
  {
    gameId: integer()
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    // 1 is the main category; 2, 3… are the overflow categories.
    position: integer().notNull(),
    categoryId: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.gameId, t.position] })],
);

export const departments = sqliteTable("departments", {
  id: integer().primaryKey({ autoIncrement: true }),
  slug: text().notNull().unique(),
  name: text().notNull(),
  barred: integer({ mode: "boolean" }).notNull().default(false),
  roleId: text().notNull(),
  roleOwned: integer({ mode: "boolean" }).notNull(),
});

export const teams = sqliteTable(
  "teams",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    gameId: integer()
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    name: text().notNull(),
    roleId: text().notNull(),
    textChannelId: text().notNull(),
    voiceChannelId: text().notNull(),
  },
  (t) => [unique().on(t.gameId, t.name)],
);

export const participants = sqliteTable(
  "participants",
  {
    studentId: text().primaryKey(),
    nickname: text().notNull(),
    alumni: integer({ mode: "boolean" }).notNull().default(false),
    secretHash: text(),
  },
  (t) => [check("participants_alumni_secret", sql`${t.alumni} = 0 or ${t.secretHash} is not null`)],
);

export const participantGames = sqliteTable(
  "participant_games",
  {
    studentId: text()
      .notNull()
      .references(() => participants.studentId, { onDelete: "cascade" }),
    gameId: integer()
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    // Must be a team of `gameId`; checked in code (see plan.md, "Choices").
    teamId: integer().references(() => teams.id, { onDelete: "set null" }),
    // The default only lets SQLite add the columns; the import always writes both.
    inGameName: text().notNull().default(""),
    /** The account ID in that game: a Riot ID, a Steam hex ID, an RoV UID… */
    inGameIdentifier: text().notNull().default(""),
  },
  (t) => [
    primaryKey({ columns: [t.studentId, t.gameId] }),
    unique().on(t.gameId, t.inGameIdentifier),
  ],
);

export const staff = sqliteTable("staff", {
  studentId: text().primaryKey(),
  nickname: text().notNull(),
});

export const staffDepartments = sqliteTable(
  "staff_departments",
  {
    studentId: text()
      .notNull()
      .references(() => staff.studentId, { onDelete: "cascade" }),
    departmentId: integer()
      .notNull()
      .references(() => departments.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.studentId, t.departmentId] })],
);

export const gameManagers = sqliteTable(
  "game_managers",
  {
    studentId: text()
      .notNull()
      .references(() => staff.studentId, { onDelete: "cascade" }),
    gameId: integer()
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.studentId, t.gameId] })],
);

// No FK to participants or staff: one student ID in both rosters still has one link, and /link
// works for externals.
export const links = sqliteTable("links", {
  studentId: text().primaryKey(),
  discordUserId: text().notNull().unique(),
});

// Locked out at failedCount >= 5; /alumni unlock deletes the row.
export const alumniAttempts = sqliteTable("alumni_attempts", {
  discordUserId: text().primaryKey(),
  failedCount: integer().notNull().default(0),
});
