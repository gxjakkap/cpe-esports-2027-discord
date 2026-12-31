// What a finished KMUTT sign-in leads to, and what the member and the log see. Pure (no DB, no
// env) so vitest can import it. Design: docs/feature/13-verify-onboarding/requirement.md.
import { EmbedBuilder } from "discord.js";
import type { SignInOutcome } from "./oauth-server.js";
import type { RosterKind } from "./oauth-state.js";

export interface VerifyFacts {
  discordUserId: string;
  isMember: boolean;
  /** The student ID is in the roster the command was for. */
  inRoster: boolean;
  inOtherRoster: boolean;
  /** The Discord user the student ID is linked to. */
  idLinkedTo: string | null;
  /** The student ID the Discord user is linked to. */
  userLinkedTo: string | null;
}

export type VerifyOutcome =
  | { result: "not-member" }
  | { result: "not-in-roster"; useOther: boolean }
  | { result: "id-taken"; by: string }
  | { result: "user-taken"; by: string }
  | { result: "linked"; isNew: boolean };

export function decideVerify(f: VerifyFacts): VerifyOutcome {
  if (!f.isMember) {
    return { result: "not-member" };
  }
  if (!f.inRoster) {
    return { result: "not-in-roster", useOther: f.inOtherRoster };
  }
  // One link per ID and per account, so a link of the ID to this account is the same pair.
  if (f.idLinkedTo === f.discordUserId) {
    return { isNew: false, result: "linked" };
  }
  if (f.idLinkedTo !== null) {
    return { by: f.idLinkedTo, result: "id-taken" };
  }
  if (f.userLinkedTo !== null) {
    return { by: f.userLinkedTo, result: "user-taken" };
  }
  return { isNew: true, result: "linked" };
}

const ROSTER_NAME: Record<RosterKind, string> = {
  participant: "รายชื่อผู้เข้าแข่งขัน",
  staff: "รายชื่อทีมงาน",
};
const OTHER_COMMAND: Record<RosterKind, string> = {
  participant: "หากคุณเป็นทีมงาน กรุณาใช้คำสั่ง /verifystaff แทน",
  staff: "หากคุณเป็นผู้เข้าแข่งขัน กรุณาใช้คำสั่ง /verify แทน",
};

export interface PageContext {
  roster: RosterKind;
  studentId: string;
  /** The `supportChannel` name, or null when it's unset or gone. */
  supportName: string | null;
  /** A sync step failed, or a base role isn't set. */
  syncTrouble: boolean;
}

/** The Thai result page for an outcome. */
export function verifyPage(outcome: VerifyOutcome, ctx: PageContext): SignInOutcome {
  const contact = `กรุณาติดต่อทีมงานที่ ${ctx.supportName === null ? "ช่อง support" : `#${ctx.supportName}`} ใน Discord`;
  switch (outcome.result) {
    case "not-member": {
      return {
        message: "กรุณาเข้าร่วมเซิร์ฟเวอร์ CPE Esports 2027 ก่อน แล้วใช้คำสั่งเดิมในเซิร์ฟเวอร์อีกครั้ง",
        ok: false,
      };
    }
    case "not-in-roster": {
      const parts = [`ไม่พบรหัสนักศึกษา ${ctx.studentId} ใน${ROSTER_NAME[ctx.roster]}`];
      if (outcome.useOther) {
        parts.push(OTHER_COMMAND[ctx.roster]);
      }
      parts.push(`หากคิดว่าเป็นข้อผิดพลาด ${contact}`);
      return { message: parts.join(" "), ok: false };
    }
    case "id-taken": {
      return {
        message: `รหัสนักศึกษา ${ctx.studentId} เชื่อมกับบัญชี Discord อื่นแล้ว ${contact}`,
        ok: false,
      };
    }
    case "user-taken": {
      return { message: `บัญชี Discord นี้เชื่อมกับรหัสนักศึกษาอื่นแล้ว ${contact}`, ok: false };
    }
    case "linked": {
      const welcome = "ยืนยันตัวตนสำเร็จ ยินดีต้อนรับสู่ CPE Esports 2027";
      return {
        message: ctx.syncTrouble ? `${welcome} แต่บอทให้ยศหรือตั้งชื่อเล่นได้ไม่ครบ ${contact}` : welcome,
        ok: true,
      };
    }
  }
}

const VERIFIED_COLOR = 0x1a_7f_37;
const REJECTED_COLOR = 0xcf_22_2e;
const FIELD_LIMIT = 1024;

export interface Who {
  discordUserId: string;
  studentId: string;
  roster: RosterKind;
}

/** The `logChannel` embed, or null for outcomes that aren't logged. `notes` are sync problems. */
export function verifyLogEmbed(
  outcome: VerifyOutcome,
  who: Who,
  notes: string[],
): EmbedBuilder | null {
  if (outcome.result === "not-member") {
    return null;
  }
  const verified = outcome.result === "linked";
  const embed = new EmbedBuilder()
    .setTitle(verified ? "Verified" : "Verification rejected")
    .setColor(verified ? VERIFIED_COLOR : REJECTED_COLOR)
    .addFields(
      { inline: true, name: "User", value: `<@${who.discordUserId}>\n\`${who.discordUserId}\`` },
      { inline: true, name: "Student ID", value: `\`${who.studentId}\`` },
      { inline: true, name: "Roster", value: who.roster },
    )
    .setTimestamp();

  switch (outcome.result) {
    case "linked": {
      embed.setDescription(
        outcome.isNew ? "New link." : "Already linked to this account (existing link); resynced.",
      );
      break;
    }
    case "not-in-roster": {
      embed.setDescription(
        `Not in the ${who.roster} roster${outcome.useOther ? " (but in the other one)" : ""}.`,
      );
      break;
    }
    case "id-taken": {
      embed.setDescription(`Already linked: the student ID belongs to <@${outcome.by}>.`);
      break;
    }
    case "user-taken": {
      embed.setDescription(`Already linked: the account is linked to \`${outcome.by}\`.`);
      break;
    }
  }

  if (notes.length > 0) {
    const text = notes.join("\n");
    embed.addFields({
      name: "Sync problems",
      value: text.length > FIELD_LIMIT ? `${text.slice(0, FIELD_LIMIT - 1)}…` : text,
    });
  }
  return embed;
}
