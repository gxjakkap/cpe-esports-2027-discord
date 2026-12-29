import type { GuildMember } from "discord.js";
import type { Event } from "../types.js";

// A linked member who rejoins gets their roles and nickname back. Leaving never unlinks.
const guildMemberAdd: Event<"guildMemberAdd"> = {
  async execute(member: GuildMember) {
    try {
      // Loaded lazily (not a top-level import) so this module stays importable
      // without pulling in bun:sqlite; see src/lib/db.ts.
      const { syncMember } = await import("../lib/member-state.js");
      const result = await syncMember(member);
      if (result.linked && result.failed.length > 0) {
        console.warn(`[guildMemberAdd] sync of ${member.id} failed:`, result.failed);
      }
    } catch (error) {
      console.error(`[guildMemberAdd] couldn't sync ${member.id}:`, error);
    }
  },
  name: "guildMemberAdd",
};

export default guildMemberAdd;
