import { eq } from "drizzle-orm";
import { type Db, getDb } from "./db.js";
import { settings } from "./schema.js";

export interface SettingsStore {
  get: (key: string) => string | null;
  set: (key: string, value: string) => void;
  remove: (key: string) => void;
  list: () => { key: string; value: string }[];
}

export function createSettingsStore(db: Db): SettingsStore {
  return {
    get(key) {
      return db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null;
    },
    list() {
      return db.select().from(settings).orderBy(settings.key).all();
    },
    remove(key) {
      db.delete(settings).where(eq(settings.key, key)).run();
    },
    set(key, value) {
      db.insert(settings)
        .values({ key, value })
        .onConflictDoUpdate({ set: { value }, target: settings.key })
        .run();
    },
  };
}

let settingsStore: SettingsStore | undefined;

export function getSettingsStore(): SettingsStore {
  settingsStore ??= createSettingsStore(getDb());
  return settingsStore;
}

// ponytail: no vitest coverage here, same reason as db.ts. Self-check:
// `SKIP_ENV_VALIDATION=true bun run src/lib/settings-store.ts`.
if (import.meta.main) {
  const { createDb } = await import("./db.js");

  const db = createDb(":memory:");
  const store = createSettingsStore(db);

  if (store.get("missing") !== null) {
    throw new Error("expected missing key to return null");
  }

  store.set("a", "1");
  store.set("a", "2");
  if (store.get("a") !== "2") {
    throw new Error(`expected set to upsert, got ${store.get("a")}`);
  }

  store.set("b", "3");
  const rows = store.list();
  if (rows.length !== 2 || rows[0]?.key !== "a" || rows[1]?.key !== "b") {
    throw new Error(`expected ordered list of 2 rows, got ${JSON.stringify(rows)}`);
  }

  store.remove("a");
  store.remove("never-set");
  if (store.get("a") !== null || store.get("b") !== "3") {
    throw new Error("expected remove to delete only the given key");
  }

  db.$client.close();
  console.log("settings-store self-check passed");
}
