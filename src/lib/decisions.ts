import {
  type ChatInputCommandInteraction,
  EmbedBuilder,
  type InteractionReplyOptions,
  MessageFlags,
} from "discord.js";

import { chunkLines } from "./chunk-lines.js";

/** What a destructive command will do, built from the current state. */
export interface Plan {
  /** One line naming the action, such as `delete game valorant`. */
  summary: string;
  /** Everything the action will change. Confirm compares it to spot a changed state. */
  preview: string;
  /** Applies the action and returns the result text for the admin. */
  run: () => Promise<string>;
}

/** Builds the plan from the current state, or explains why it can't. Called again on confirm. */
export type Prepare = () => Promise<Plan | { error: string }>;

export type ProposeResult = { error: string } | { plan: Plan; replaced: string | null };

export type ConfirmOutcome =
  | { kind: "none" }
  | { kind: "expired"; summary: string }
  | { kind: "error"; summary: string; error: string }
  | { kind: "changed"; plan: Plan }
  | { kind: "ran"; summary: string; result: string }
  | { kind: "failed"; summary: string; error: string };

interface Pending {
  expiresAt: number;
  plan: Plan;
  prepare: Prepare;
}

const TEN_MINUTES = 10 * 60 * 1000;

export function createDecisionStore({ now = Date.now, ttlMs = TEN_MINUTES } = {}) {
  const pending = new Map<string, Pending>();

  async function propose(userId: string, prepare: Prepare): Promise<ProposeResult> {
    const plan = await prepare();
    if ("error" in plan) {
      return plan;
    }
    const replaced = pending.get(userId)?.plan.summary ?? null;
    pending.set(userId, { expiresAt: now() + ttlMs, plan, prepare });
    return { plan, replaced };
  }

  async function confirm(userId: string): Promise<ConfirmOutcome> {
    const entry = pending.get(userId);
    if (entry === undefined) {
      return { kind: "none" };
    }
    // Taken out before any await, so a second confirm finds nothing to run.
    pending.delete(userId);
    const { summary } = entry.plan;
    if (now() >= entry.expiresAt) {
      return { kind: "expired", summary };
    }

    const plan = await entry.prepare();
    if ("error" in plan) {
      return { error: plan.error, kind: "error", summary };
    }
    if (plan.preview !== entry.plan.preview) {
      pending.set(userId, { expiresAt: now() + ttlMs, plan, prepare: entry.prepare });
      return { kind: "changed", plan };
    }

    try {
      return { kind: "ran", result: await plan.run(), summary };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : String(error),
        kind: "failed",
        summary,
      };
    }
  }

  /** Drops the pending decision and returns its summary, or null if there was none. */
  function cancel(userId: string): string | null {
    const summary = pending.get(userId)?.plan.summary ?? null;
    pending.delete(userId);
    return summary;
  }

  return { cancel, confirm, propose };
}

/** The bot's one store, shared by `/decision` and every destructive command. */
export const decisions = createDecisionStore();

export function formatProposal({ plan, replaced }: { plan: Plan; replaced: string | null }) {
  const parts = [plan.preview, "Run `/decision confirm` to apply, or `/decision cancel`."];
  if (replaced !== null) {
    parts.unshift(`Replaced pending: ${replaced}.`);
  }
  return parts.join("\n\n");
}

export function confirmReply(outcome: ConfirmOutcome): string {
  switch (outcome.kind) {
    case "none": {
      return "Nothing to confirm.";
    }
    case "expired": {
      return `Nothing to confirm: "${outcome.summary}" expired.`;
    }
    case "error": {
      return outcome.error;
    }
    case "changed": {
      return `The state changed since the preview.\n\n${formatProposal({ plan: outcome.plan, replaced: null })}`;
    }
    case "ran": {
      return outcome.result;
    }
    case "failed": {
      return `Failed: ${outcome.summary}: ${outcome.error}`;
    }
  }
}

const MAX_MESSAGE_LENGTH = 2000;

/** Sends `text` in messages under Discord's length limit, after a reply or a defer. Pings nobody. */
export async function replyInChunks(
  interaction: ChatInputCommandInteraction,
  text: string,
  ephemeral = true,
) {
  const [first = "", ...rest] = chunkLines(text.split("\n"), MAX_MESSAGE_LENGTH);
  const allowedMentions = { parse: [] };
  const message: InteractionReplyOptions = {
    allowedMentions,
    ...(ephemeral ? { flags: MessageFlags.Ephemeral } : {}),
  };
  await (interaction.deferred
    ? interaction.editReply({ allowedMentions, content: first })
    : interaction.reply({ ...message, content: first }));
  for (const content of rest) {
    await interaction.followUp({ ...message, content });
  }
}

const MAX_FIELD_LENGTH = 1024;
const LOG_STYLE = {
  cancelled: { color: 0x95_a5_a6, field: null, title: "Decision cancelled" },
  failed: { color: 0xfe_e7_5c, field: "Error", title: "Decision FAILED" },
  ran: { color: 0xed_42_45, field: "Result", title: "Decision confirmed" },
} as const;

function clip(text: string): string {
  return text.length > MAX_FIELD_LENGTH ? `${text.slice(0, MAX_FIELD_LENGTH - 1)}…` : text;
}

export function buildDecisionLogEmbed(entry: {
  detail?: string;
  result: keyof typeof LOG_STYLE;
  summary: string;
  userId: string;
}): EmbedBuilder {
  const style = LOG_STYLE[entry.result];
  const embed = new EmbedBuilder()
    .setTitle(style.title)
    .setColor(style.color)
    .addFields(
      { inline: true, name: "Admin", value: `<@${entry.userId}>` },
      { inline: true, name: "Decision", value: clip(entry.summary) },
    )
    .setTimestamp();
  if (style.field !== null && entry.detail !== undefined) {
    embed.addFields({ name: style.field, value: clip(entry.detail || "(none)") });
  }
  return embed;
}
