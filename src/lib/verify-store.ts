// The DB side of verification: roster presence, existing links, and creating a link. Handlers
// import this lazily (it pulls in bun:sqlite). Plan: docs/feature/13-verify-onboarding/plan.md.
import { deepStrictEqual } from "node:assert/strict";
import { eq } from "drizzle-orm";
import type { Db } from "./db.js";
import * as s from "./schema.js";

export interface VerifyLookup {
  inParticipants: boolean;
  inStaff: boolean;
  /** The Discord user the student ID is linked to. */
  idLinkedTo: string | null;
  /** The student ID the Discord user is linked to. */
  userLinkedTo: string | null;
}

export function lookup(db: Db, studentId: string, discordUserId: string): VerifyLookup {
  const has = (table: typeof s.participants | typeof s.staff) =>
    db
      .select({ studentId: table.studentId })
      .from(table)
      .where(eq(table.studentId, studentId))
      .get() !== undefined;
  return {
    idLinkedTo:
      db.select().from(s.links).where(eq(s.links.studentId, studentId)).get()?.discordUserId ??
      null,
    inParticipants: has(s.participants),
    inStaff: has(s.staff),
    userLinkedTo:
      db.select().from(s.links).where(eq(s.links.discordUserId, discordUserId)).get()?.studentId ??
      null,
  };
}

/** False when the ID or the account got linked in the meantime (a racing sign-in). */
export function insertLink(db: Db, studentId: string, discordUserId: string): boolean {
  try {
    db.insert(s.links).values({ discordUserId, studentId }).run();
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE constraint failed")) {
      return false;
    }
    throw error;
  }
}

// ponytail: no vitest coverage here, same reason as db.ts. Self-check:
// `SKIP_ENV_VALIDATION=true bun run src/lib/verify-store.ts`.
if (import.meta.main) {
  const { createDb } = await import("./db.js");

  const db = createDb(":memory:");
  db.insert(s.participants).values({ nickname: "a", studentId: "p1" }).run();
  db.insert(s.staff).values({ nickname: "b", studentId: "s1" }).run();

  deepStrictEqual(lookup(db, "p1", "u1"), {
    idLinkedTo: null,
    inParticipants: true,
    inStaff: false,
    userLinkedTo: null,
  });
  deepStrictEqual(insertLink(db, "p1", "u1"), true);
  deepStrictEqual(insertLink(db, "p1", "u2"), false);
  deepStrictEqual(insertLink(db, "s1", "u1"), false);
  deepStrictEqual(lookup(db, "s1", "u1"), {
    idLinkedTo: null,
    inParticipants: false,
    inStaff: true,
    userLinkedTo: "p1",
  });
  deepStrictEqual(lookup(db, "p1", "u2").idLinkedTo, "u1");

  db.$client.close();
  console.log("verify-store self-check passed");
}
