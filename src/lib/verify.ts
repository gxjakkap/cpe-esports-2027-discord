// The verify flow behind the KMUTT sign-in: match the roster, link, sync, log.
// Plan: docs/feature/13-verify-onboarding/plan.md.
import { type Client, DiscordAPIError, type Guild, RESTJSONErrorCodes } from "discord.js";
import { env } from "../env.js";
import { logAction } from "./action-log.js";
import type { OnSignIn } from "./oauth-server.js";
import { decideVerify, verifyLogEmbed, verifyPage } from "./verify-rules.js";

async function fetchMember(guild: Guild, userId: string) {
  try {
    return await guild.members.fetch(userId);
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember) {
      return null;
    }
    throw error;
  }
}

export function createOnSignIn(client: Client): OnSignIn {
  return async ({ discordUserId, kind, user }) => {
    const studentId = user.id;
    // Loaded lazily (not top-level imports) so this module stays importable without pulling in
    // bun:sqlite; see src/lib/db.ts.
    const { getDb } = await import("./db.js");
    const { insertLink, lookup } = await import("./verify-store.js");
    const { getSettingsStore } = await import("./settings-store.js");
    const { syncMember } = await import("./member-state.js");
    const db = getDb();

    const guild = await client.guilds.fetch(env.DISCORD_GUILD_ID);
    const member = await fetchMember(guild, discordUserId);
    const decide = () => {
      const found = lookup(db, studentId, discordUserId);
      const [inRoster, inOtherRoster] =
        kind === "participant"
          ? [found.inParticipants, found.inStaff]
          : [found.inStaff, found.inParticipants];
      return decideVerify({
        ...found,
        discordUserId,
        inOtherRoster,
        inRoster,
        isMember: member !== null,
      });
    };

    let outcome = decide();
    if (outcome.result === "linked" && outcome.isNew && !insertLink(db, studentId, discordUserId)) {
      // A racing sign-in linked the ID or the account first; decide again against it.
      outcome = decide();
      if (outcome.result === "linked" && outcome.isNew) {
        throw new Error(
          `linking ${studentId} to ${discordUserId} failed without a conflicting link`,
        );
      }
    }

    const notes: string[] = [];
    if (outcome.result === "linked" && member !== null) {
      try {
        const result = await syncMember(member);
        if (result.linked) {
          notes.push(...result.plan.warnings, ...result.failed.map((label) => `Failed: ${label}`));
        }
      } catch (error) {
        // The link stands; an admin can /resync once the cause is fixed.
        console.error(`[verify] sync of ${discordUserId} failed:`, error);
        notes.push("Sync threw; see the console.");
      }
    }

    const embed = verifyLogEmbed(outcome, { discordUserId, roster: kind, studentId }, notes);
    if (embed !== null) {
      await logAction(guild, embed);
    }

    const supportId = getSettingsStore().get("supportChannel");
    const support =
      supportId === null ? null : await guild.channels.fetch(supportId).catch(() => null);
    return verifyPage(outcome, {
      roster: kind,
      studentId,
      supportName: support?.name ?? null,
      syncTrouble: notes.length > 0,
    });
  };
}
