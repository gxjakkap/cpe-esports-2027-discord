import { describe, expect, it } from "vitest";

import { NICKNAME_LIMIT, buildNickname, cohort } from "../lib/nickname";

const gun = { emoji: "🔫", gameId: 1 };
const chicken = { emoji: "🍗", gameId: 2 };
const segmenter = new Intl.Segmenter("th", { granularity: "grapheme" });
const graphemesOf = (text: string) => [...segmenter.segment(text)].map((part) => part.segment);

describe(cohort, () => {
  it("subtracts 29 from the first two digits", () => {
    expect(cohort("67070501001")).toBe("38");
    expect(cohort("30070501001")).toBe("1");
  });

  it("is null for an ID that isn't all digits", () => {
    expect(cohort("EXT-001")).toBeNull();
    expect(cohort("67a")).toBeNull();
    expect(cohort("6")).toBeNull();
    expect(cohort("")).toBeNull();
  });

  it("is null when the result would be below 1", () => {
    expect(cohort("29000000")).toBeNull();
    expect(cohort("01000000")).toBeNull();
  });
});

describe(buildNickname, () => {
  it("builds the participant format", () => {
    expect(
      buildNickname({
        games: [gun, chicken],
        nickname: "กันต์",
        staff: false,
        studentId: "67070501001",
      }),
    ).toBe("กันต์ 38 🔫🍗");
  });

  it("builds the staff format", () => {
    expect(
      buildNickname({ games: [gun], nickname: "บี", staff: true, studentId: "66070501002" }),
    ).toBe("[Staff] บี 37 🔫");
  });

  it("orders emojis by game creation, whatever order they arrive in", () => {
    expect(
      buildNickname({
        games: [chicken, gun],
        nickname: "a",
        staff: false,
        studentId: "67070501001",
      }),
    ).toBe("a 38 🔫🍗");
  });

  it("leaves out the cohort for a non-numeric ID and empty parts entirely", () => {
    expect(buildNickname({ games: [], nickname: " เอ ", staff: true, studentId: "EXT-1" })).toBe(
      "[Staff] เอ",
    );
  });

  it("trims a long Thai nickname by whole graphemes and keeps cohort and emojis", () => {
    const nickname = "สมศักดิ์ศรีเจริญรุ่งเรืองยิ่งใหญ่ไพศาล";
    const result = buildNickname({
      games: [gun, chicken],
      nickname,
      staff: false,
      studentId: "67070501001",
    });

    expect(result.length).toBeLessThanOrEqual(NICKNAME_LIMIT);
    expect(result.endsWith(" 38 🔫🍗")).toBe(true);
    const kept = graphemesOf(result.slice(0, -" 38 🔫🍗".length));
    expect(kept.length).toBeGreaterThan(0);
    expect(graphemesOf(nickname).slice(0, kept.length)).toStrictEqual(kept);
  });

  it("does not leave a trailing space where the trim lands on one", () => {
    const result = buildNickname({
      games: [],
      nickname: `${"a".repeat(28)} b`,
      staff: false,
      studentId: "67070501001",
    });

    expect(result).toBe(`${"a".repeat(28)} 38`);
  });

  it("drops the name, then emojis from the end, when emojis alone are too long", () => {
    const games = Array.from({ length: 20 }, (_, i) => ({ emoji: "🎮", gameId: i }));
    const result = buildNickname({ games, nickname: "x", staff: true, studentId: "67070501001" });

    expect(result.length).toBeLessThanOrEqual(NICKNAME_LIMIT);
    expect(result.startsWith("[Staff] 38 🎮")).toBe(true);
    expect(result).not.toContain("x");
  });
});
