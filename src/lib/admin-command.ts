// Helpers shared by the admin commands that build and tear down Discord resources (/game,
// /department). The DB is loaded lazily, so tests can import this module.
import {
  type ChatInputCommandInteraction,
  DiscordAPIError,
  type Guild,
  MessageFlags,
  type OverwriteResolvable,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
} from "discord.js";
import type { BestEffortStep } from "./best-effort.js";
import { retryOnGatewayRateLimit } from "./gateway-retry.js";

const NO_MENTIONS = { parse: [] };

/** An ephemeral reply, or an edit of the deferred one, that pings nobody. */
export async function reply(interaction: ChatInputCommandInteraction, content: string) {
  await (interaction.deferred
    ? interaction.editReply({ allowedMentions: NO_MENTIONS, content })
    : interaction.reply({ allowedMentions: NO_MENTIONS, content, flags: MessageFlags.Ephemeral }));
}

/** Hidden from `@everyone`; the bot keeps what it needs to manage the channel without Administrator. */
export function privateOverwrites(guild: Guild): OverwriteResolvable[] {
  return [
    { deny: [PermissionFlagsBits.ViewChannel], id: guild.roles.everyone.id },
    {
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ManageRoles,
      ],
      id: guild.client.user.id,
    },
  ];
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const GONE: readonly number[] = [
  RESTJSONErrorCodes.UnknownChannel,
  RESTJSONErrorCodes.UnknownMember,
  RESTJSONErrorCodes.UnknownRole,
];

/** A delete or removal step where "already gone" counts as done, so a re-run picks up. */
export function removal(label: string, run: () => Promise<unknown>): BestEffortStep {
  return {
    label,
    run: async () => {
      try {
        await run();
      } catch (error) {
        if (!(error instanceof DiscordAPIError && GONE.includes(Number(error.code)))) {
          throw error;
        }
      }
    },
  };
}

/** Syncs the given linked members; members who left the server are skipped. */
export async function resyncUsers(guild: Guild, userIds: string[]) {
  const failed: string[] = [];
  if (userIds.length === 0) {
    return { failed, synced: 0 };
  }
  const { getDb } = await import("./db.js");
  const { loadSyncData, syncMember } = await import("./member-state.js");
  const syncData = loadSyncData(getDb());
  // Every member, as /resync does: a fetch by ID takes at most 100 IDs per gateway request.
  const all = await retryOnGatewayRateLimit(async () => await guild.members.fetch());
  const members = userIds.map((userId) => all.get(userId)).filter((m) => m !== undefined);
  // Sequential on purpose: member edits share Discord's per-guild rate limit.
  for (const member of members) {
    // eslint-disable-next-line no-await-in-loop
    const result = await syncMember(member, syncData);
    if (result.linked) {
      failed.push(...result.failed);
    }
  }
  return { failed, synced: members.length };
}
