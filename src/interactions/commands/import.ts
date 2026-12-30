import {
  type ChatInputCommandInteraction,
  type Guild,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type SlashCommandSubcommandBuilder,
} from "discord.js";
import { errorText, reply, resyncUsers } from "../../lib/admin-command.js";
import { type CsvRecord, parseCsv } from "../../lib/csv.js";
import { decisions, formatProposal, type Prepare, replyInChunks } from "../../lib/decisions.js";
import { plural } from "../../lib/game-rules.js";
import {
  diffParticipants,
  diffStaff,
  formatErrors,
  formatPreview,
  type ImportDiff,
  type ParticipantRow,
  type Roster,
  validateParticipants,
  validateStaff,
} from "../../lib/import-rules.js";
import { fetchCsv, MAX_BYTES, parseSourceUrl } from "../../lib/import-source.js";
import type { Command } from "../../types.js";

// Design: docs/feature/11-csv-import/requirement.md.

type Interaction = ChatInputCommandInteraction<"cached">;

// Loaded lazily (not a top-level import) so this module stays importable
// without pulling in bun:sqlite; see src/lib/db.ts.
async function loadStore() {
  const { getDb } = await import("../../lib/db.js");
  return {
    db: getDb(),
    games: await import("../../lib/game-store.js"),
    store: await import("../../lib/import-store.js"),
  };
}

/** The first row of each student: student fields are the same on every row (validated). */
function firstRows(rows: ParticipantRow[]): ParticipantRow[] {
  return [...new Map(rows.toReversed().map((row) => [row.studentId, row])).values()];
}

function report(
  roster: Roster,
  source: string,
  diff: ImportDiff,
  created: number,
  failed: string[],
) {
  const lines = [
    `Imported ${roster} from ${source}: added ${plural(diff.added, "row")}, updated ${plural(diff.updated, "row")}.`,
  ];
  if (roster === "participants") {
    lines.push(`Created ${plural(created, "team")}.`);
  }
  lines.push(`Resynced ${plural(diff.resyncUserIds.length, "linked member")}.`);
  if (failed.length > 0) {
    lines.push(`${plural(failed.length, "Discord call")} failed:`, ...failed);
  }
  return lines.join("\n");
}

/** Re-reads the database on every call; `/decision confirm` runs only if the preview is the same. */
function prepareParticipants(
  guild: Guild,
  records: CsvRecord[],
  source: string,
  userTag: string,
): Prepare {
  return async () => {
    const { db, games, store } = await loadStore();
    const ctx = store.loadParticipantContext(db);
    const valid = validateParticipants(records, ctx);
    if ("errors" in valid) {
      return { error: formatErrors(valid.errors) };
    }
    const students = firstRows(valid.rows);
    const stored = store.loadSecretHashes(db);
    const secretUnchanged = new Set<string>();
    for (const row of students) {
      const hash = stored.get(row.studentId);
      // eslint-disable-next-line no-await-in-loop -- one verify per alumni, a few hundred at most
      if (
        row.secret !== null &&
        hash !== undefined &&
        (await Bun.password.verify(row.secret, hash))
      ) {
        secretUnchanged.add(row.studentId);
      }
    }
    const diff = diffParticipants(valid.rows, ctx, secretUnchanged);

    return {
      preview: formatPreview("participants", source, diff, ctx.games.values()),
      run: async () => {
        const reason = `/import participants by ${userTag}`;
        const { createTeam } = await import("../../lib/team-create.js");
        const slugs = new Map([...ctx.games].map(([slug, game]) => [game.id, slug]));
        const created: string[] = [];
        for (const team of diff.newTeams) {
          const game = games.getGameBySlug(db, slugs.get(team.gameId)!)!;
          try {
            // eslint-disable-next-line no-await-in-loop -- sequential: Discord's rate limits
            await createTeam(db, guild, game, team.name, reason);
            created.push(`${game.emoji} ${team.name}`);
          } catch (error) {
            throw new Error(
              `couldn't create team ${team.name} in ${game.name}: ${errorText(error)}\n` +
                `Teams created and kept: ${created.join(", ") || "none"}. No rows were written; ` +
                "run the import again to continue.",
            );
          }
        }

        const hashes = new Map<string, string>();
        for (const row of students) {
          if (row.secret !== null && !secretUnchanged.has(row.studentId)) {
            // eslint-disable-next-line no-await-in-loop -- one hash per changed secret
            hashes.set(row.studentId, await Bun.password.hash(row.secret));
          }
        }
        store.applyParticipants(db, valid.rows, hashes);
        const { failed } = await resyncUsers(guild, diff.resyncUserIds);
        return report("participants", source, diff, created.length, failed);
      },
      summary: `import participants from ${source}`,
    };
  };
}

function prepareStaff(guild: Guild, records: CsvRecord[], source: string): Prepare {
  return async () => {
    const { db, store } = await loadStore();
    const ctx = store.loadStaffContext(db);
    const valid = validateStaff(records, ctx);
    if ("errors" in valid) {
      return { error: formatErrors(valid.errors) };
    }
    const diff = diffStaff(valid.rows, ctx);
    return {
      preview: formatPreview("staff", source, diff),
      run: async () => {
        store.applyStaff(db, valid.rows);
        const { failed } = await resyncUsers(guild, diff.resyncUserIds);
        return report("staff", source, diff, 0, failed);
      },
      summary: `import staff from ${source}`,
    };
  };
}

async function runImport(interaction: Interaction, roster: Roster) {
  const { guild, options, user } = interaction;
  const file = options.getAttachment("file");
  const rawUrl = options.getString("url");
  if ((file === null) === (rawUrl === null)) {
    await reply(interaction, "Give exactly one of `file` or `url`.");
    return;
  }
  let target: string;
  let source: string;
  if (file === null) {
    const parsed = parseSourceUrl(rawUrl!);
    if ("error" in parsed) {
      await reply(interaction, parsed.error);
      return;
    }
    target = parsed.url.href;
    source = `\`${parsed.url.host}\``;
  } else {
    if (file.size > MAX_BYTES) {
      await reply(interaction, "The file is larger than 1 MiB.");
      return;
    }
    target = file.url;
    source = `\`${file.name}\``;
  }

  // Fetching, validating and checking secrets can take past Discord's 3-second reply window.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const read = await fetchCsv(target);
  if ("error" in read) {
    await reply(interaction, read.error);
    return;
  }
  const parsed = parseCsv(read.text);
  if ("error" in parsed) {
    await reply(interaction, `The file isn't valid CSV, so nothing was imported: ${parsed.error}`);
    return;
  }
  const prepare =
    roster === "participants"
      ? prepareParticipants(guild, parsed.records, source, user.tag)
      : prepareStaff(guild, parsed.records, source);
  const result = await decisions.propose(user.id, prepare);
  await replyInChunks(interaction, "error" in result ? result.error : formatProposal(result));
}

const sourceOptions = (sub: SlashCommandSubcommandBuilder) =>
  sub
    .addAttachmentOption((opt) => opt.setName("file").setDescription("The CSV file, up to 1 MiB."))
    .addStringOption((opt) =>
      opt.setName("url").setDescription("An HTTPS link to the CSV, such as a presigned URL."),
    );

const importCommand: Command = {
  data: new SlashCommandBuilder()
    .setName("import")
    .setDescription("(Admin) Import a roster from CSV. Asks for /decision confirm.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sourceOptions(sub.setName("participants").setDescription("Import the participant roster.")),
    )
    .addSubcommand((sub) =>
      sourceOptions(sub.setName("staff").setDescription("Import the staff roster.")),
    ),

  async execute(interaction) {
    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "This command can only be run in a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await runImport(interaction, interaction.options.getSubcommand(true) as Roster);
  },
};

export default importCommand;
