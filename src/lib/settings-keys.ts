// The settings the bot reads, and the rules for setting them. No DB import, so tests can load this.
// Design: docs/feature/5-setup-settings-log/requirement.md#keys.
import { PermissionFlagsBits } from "discord.js";

export const CHANNEL_KEYS = [
  "logChannel",
  "honeypotChannel",
  "verifyChannel",
  "supportChannel",
] as const;
export const ROLE_KEYS = ["participantRole", "staffRole"] as const;

export type ChannelKey = (typeof CHANNEL_KEYS)[number];
export type RoleKey = (typeof ROLE_KEYS)[number];
export type SettingKey = ChannelKey | RoleKey;

function isRoleKey(key: SettingKey): key is RoleKey {
  return (ROLE_KEYS as readonly string[]).includes(key);
}

export function missingSettingMessage(key: SettingKey): string {
  const fix = isRoleKey(key) ? "`/setup`" : `\`/settings set-channel key:${key}\``;
  return `\`${key}\` isn't set. Run ${fix}.`;
}

export function formatSetting(key: SettingKey, value: string | null): string {
  if (value === null) {
    return `\`${key}\`: not set`;
  }
  return `\`${key}\`: ${isRoleKey(key) ? `<@&${value}>` : `<#${value}>`} (\`${value}\`)`;
}

/**
 * The honeypot must not share a channel with any other key: members post in verify and support,
 * and a ban log inside the honeypot would be read by the spammers it bans.
 */
export function validateChannelSetting(
  key: ChannelKey,
  channelId: string,
  current: Record<ChannelKey, string | null>,
): string | null {
  if (key === "honeypotChannel") {
    const clash = CHANNEL_KEYS.find((other) => other !== key && current[other] === channelId);
    return clash === undefined ? null : `The honeypot can't be the same channel as \`${clash}\`.`;
  }
  if (current.honeypotChannel === channelId) {
    return `That channel is the honeypot: anyone posting there is banned, so it can't be \`${key}\`.`;
  }
  return null;
}

const REQUIRED: Record<ChannelKey, { flag: bigint; warning: string }[]> = {
  honeypotChannel: [
    { flag: PermissionFlagsBits.BanMembers, warning: "Bot lacks **Ban Members**: bans will fail." },
    {
      flag: PermissionFlagsBits.ViewChannel,
      warning: "Bot can't see the honeypot channel: it won't notice messages there.",
    },
    {
      flag: PermissionFlagsBits.ManageMessages,
      warning: "Bot lacks **Manage Messages** in the honeypot channel: messages won't be deleted.",
    },
  ],
  logChannel: [
    { flag: PermissionFlagsBits.ViewChannel, warning: "Bot can't see the log channel." },
    {
      flag: PermissionFlagsBits.SendMessages,
      warning: "Bot can't send messages in the log channel: nothing will be logged.",
    },
    {
      flag: PermissionFlagsBits.EmbedLinks,
      warning: "Bot lacks **Embed Links** in the log channel: log embeds will fail.",
    },
  ],
  supportChannel: [],
  verifyChannel: [
    { flag: PermissionFlagsBits.ViewChannel, warning: "Bot can't see the verify channel." },
    {
      flag: PermissionFlagsBits.ManageMessages,
      warning: "Bot lacks **Manage Messages** in the verify channel: messages won't be deleted.",
    },
    {
      flag: PermissionFlagsBits.SendMessages,
      warning: "Bot can't send messages in the verify channel: `/verifyprompt` will fail.",
    },
    {
      flag: PermissionFlagsBits.EmbedLinks,
      warning: "Bot lacks **Embed Links** in the verify channel: `/verifyprompt` will fail.",
    },
  ],
};

/** `has` answers whether the bot holds a permission in the channel. */
export function channelPermissionWarnings(
  key: ChannelKey,
  has: (flag: bigint) => boolean,
): string[] {
  return REQUIRED[key].filter(({ flag }) => !has(flag)).map(({ warning }) => warning);
}
