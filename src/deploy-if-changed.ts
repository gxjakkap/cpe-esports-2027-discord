/**
 * Deploy slash commands only if the command definitions changed since the
 * last successful deploy. Avoids re-hitting Discord's rate-limited command
 * registration endpoint on every container restart.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Command } from "./types.js";

export function hashCommands(cmds: Command[]): string {
  const payload = cmds.map((cmd) => cmd.data.toJSON());
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

if (import.meta.main) {
  // Loaded here, not at the top, so tests can import hashCommands without env
  // or a generated manifest.
  const [{ env }, { commands }] = await Promise.all([
    import("./env.js"),
    import("./commands.manifest.js"),
  ]);
  const hashPath = path.join(path.dirname(env.DISCORD_DB_PATH), "commands.hash");

  const hash = hashCommands(commands);

  const previousHash = (() => {
    try {
      return readFileSync(hashPath, "utf-8");
    } catch {
      return null;
    }
  })();

  if (previousHash === hash) {
    console.log("Slash commands unchanged, skipping deploy.");
    process.exit(0);
  }

  await import("./deploy-cmd.js");

  mkdirSync(path.dirname(hashPath), { recursive: true });
  writeFileSync(hashPath, hash);
}
