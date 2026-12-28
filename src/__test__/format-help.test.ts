import { describe, expect, it } from "vitest";

import { formatHelp } from "../lib/format-help";

describe(formatHelp, () => {
  it("lists each command's name and description, sorted alphabetically", () => {
    const text = formatHelp([
      { description: "(Admin) Post a message as the bot.", name: "sendmessage" },
      { description: "Replies with Pong!", name: "ping" },
    ]);

    expect(text).toBe(
      [
        "**/ping** — Replies with Pong!",
        "**/sendmessage** — (Admin) Post a message as the bot.",
      ].join("\n"),
    );
  });

  it("returns an empty string for no commands", () => {
    expect(formatHelp([])).toBe("");
  });
});
