/**
 * Build-time codegen: scans src/interactions/commands and writes
 * src/commands.manifest.ts with explicit static imports, so the bot and
 * deploy-cmd.ts need no runtime glob scan.
 */

import { readdirSync } from "node:fs";
import path from "node:path";

const commandsDir = path.join(import.meta.dir, "..", "src", "interactions", "commands");
const manifestPath = path.join(import.meta.dir, "..", "src", "commands.manifest.ts");

const files = readdirSync(commandsDir)
  .filter((f) => f.endsWith(".ts"))
  .toSorted();

const importLines = files.map((f, i) => {
  const name = `cmd${i}`;
  // Use .js extension so the static import resolves correctly after bundling
  const modulePath = `./interactions/commands/${f.replace(/\.ts$/u, ".js")}`;
  return `import ${name} from "${modulePath}";`;
});

const exportNames = files.map((_, i) => `cmd${i}`);

const content = [
  "// AUTO-GENERATED do not edit by hand.",
  "// Re-run scripts/gen-cmd-manifest.ts to update.",
  'import type { Command } from "./types.js";',
  "",
  ...importLines,
  "",
  `export const commands: Command[] = [${exportNames.join(", ")}];`,
  "",
].join("\n");

await Bun.write(manifestPath, content);
console.log(`Generated commands.manifest.ts with ${files.length} command(s):`);
for (const f of files) {
  console.log(`  • ${f}`);
}
