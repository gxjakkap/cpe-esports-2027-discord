import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { chunkLines } from "../../lib/chunk-lines.js";
import { retryOnGatewayRateLimit } from "../../lib/gateway-retry.js";
import { type SyncPlan, isNoop } from "../../lib/member-sync.js";
import type { Command } from "../../types.js";

const DISCORD_MESSAGE_LIMIT = 2000;

function section(title: string, lines: string[]): string[] {
  return lines.length === 0 ? [] : ["", `${title} (${lines.length}):`, ...lines];
}

/** The reply for one member's sync. */
export function formatSyncResult(userId: string, plan: SyncPlan, failed: string[]): string[] {
  const roles = (ids: string[]) => ids.map((roleId) => `<@&${roleId}>`).join(", ");
  const changes = [
    ...(plan.add.length > 0 ? [`Added: ${roles(plan.add)}`] : []),
    ...(plan.remove.length > 0 ? [`Removed: ${roles(plan.remove)}`] : []),
    ...(plan.nickname === null ? [] : [`Nickname: ${plan.nickname}`]),
  ];
  return [
    `**Synced <@${userId}>.**`,
    ...(changes.length === 0 ? ["Already correct."] : changes),
    ...section("Warnings", plan.warnings),
    ...section("Failed", failed),
  ];
}

export interface ResyncTally {
  updated: number;
  alreadyCorrect: number;
  notInServer: string[];
  warnings: Set<string>;
  failed: string[];
}

/** The report for a sync of every linked member. */
export function formatResyncReport(tally: ResyncTally): string[] {
  return [
    "**Resync done.**",
    `Updated: ${tally.updated}`,
    `Already correct: ${tally.alreadyCorrect}`,
    ...section(
      "Not in server",
      tally.notInServer.map((userId) => `<@${userId}>`),
    ),
    ...section("Warnings", [...tally.warnings]),
    ...section("Failed", tally.failed),
  ];
}

const resync: Command = {
  data: new SlashCommandBuilder()
    .setName("resync")
    .setDescription("(Admin) Reapply roles and nickname to one linked member, or to all of them.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption((opt) =>
      opt.setName("user").setDescription("Only this member; every linked member if left out."),
    ),

  async execute(interaction) {
    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "This command can only be run in a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    // Loaded lazily (not a top-level import) so this module stays importable
    // without pulling in bun:sqlite; see src/lib/db.ts.
    const { getDb } = await import("../../lib/db.js");
    const { loadSyncData, syncMember } = await import("../../lib/member-state.js");
    const { guild } = interaction;
    const data = loadSyncData(getDb());

    let lines: string[];
    const user = interaction.options.getUser("user");
    if (user === null) {
      const members = await retryOnGatewayRateLimit(async () => await guild.members.fetch());
      const tally: ResyncTally = {
        alreadyCorrect: 0,
        failed: [],
        notInServer: [],
        updated: 0,
        warnings: new Set(),
      };
      // Sequential on purpose: member edits share Discord's per-guild rate limit.
      for (const userId of data.links.keys()) {
        const member = members.get(userId);
        if (member === undefined) {
          tally.notInServer.push(userId);
          continue;
        }
        // eslint-disable-next-line no-await-in-loop
        const result = await syncMember(member, data);
        if (!result.linked) {
          continue;
        }
        for (const warning of result.plan.warnings) {
          tally.warnings.add(warning);
        }
        if (result.failed.length > 0) {
          tally.failed.push(...result.failed);
        } else if (!isNoop(result.plan)) {
          tally.updated += 1;
        } else {
          tally.alreadyCorrect += 1;
        }
      }
      lines = formatResyncReport(tally);
    } else {
      const member = interaction.options.getMember("user");
      if (member === null) {
        lines = [`<@${user.id}> isn't in the server.`];
      } else {
        const result = await syncMember(member, data);
        lines = result.linked
          ? formatSyncResult(user.id, result.plan, result.failed)
          : [`<@${user.id}> isn't linked.`];
      }
    }

    try {
      const [first, ...rest] = chunkLines(lines, DISCORD_MESSAGE_LIMIT);
      await interaction.editReply({ allowedMentions: { parse: [] }, content: first ?? "" });
      for (const content of rest) {
        // eslint-disable-next-line no-await-in-loop
        await interaction.followUp({
          allowedMentions: { parse: [] },
          content,
          flags: MessageFlags.Ephemeral,
        });
      }
    } catch (error) {
      // A long resync can outlive the 15-minute interaction token; keep the report somewhere.
      console.error("[resync] couldn't send the report:", error, `\n${lines.join("\n")}`);
    }
  },
};

export default resync;
