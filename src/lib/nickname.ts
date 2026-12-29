// Builds a member's nickname from roster data. Pure, so tests can load it.
// Design: docs/feature/7-member-sync/requirement.md#nickname.

// Discord's cap. Counted in UTF-16 units (`length`), which is never less than Discord's own count,
// so a built nickname is never rejected for length.
export const NICKNAME_LIMIT = 32;

const graphemes = new Intl.Segmenter("th", { granularity: "grapheme" });

/** First two digits of the student ID minus 29 (`67…` → `38`); null for non-numeric IDs. */
export function cohort(studentId: string): string | null {
  if (!/^\d{2,}$/.test(studentId)) {
    return null;
  }
  const value = Number(studentId.slice(0, 2)) - 29;
  return value >= 1 ? String(value) : null;
}

export interface NicknameInput {
  staff: boolean;
  nickname: string;
  studentId: string;
  /** Games shown as emojis: played ones for participants, managed ones for staff. */
  games: { gameId: number; emoji: string }[];
}

export function buildNickname({ staff, nickname, studentId, games }: NicknameInput): string {
  const year = cohort(studentId) ?? "";
  const emojis = games.toSorted((a, b) => a.gameId - b.gameId).map((game) => game.emoji);
  const compose = (name: string, shown: string[]) =>
    [staff ? "[Staff]" : "", name, year, shown.join("")].filter((part) => part !== "").join(" ");

  // Trim the name a whole grapheme at a time, so a Thai vowel or tone mark keeps its letter.
  const name = [...graphemes.segment(nickname.trim())].map((part) => part.segment);
  while (name.length > 0 && compose(name.join("").trimEnd(), emojis).length > NICKNAME_LIMIT) {
    name.pop();
  }
  const fitted = name.join("").trimEnd();
  if (fitted !== "") {
    return compose(fitted, emojis);
  }

  // Even with no name it's too long: drop emojis from the end.
  while (emojis.length > 0 && compose("", emojis).length > NICKNAME_LIMIT) {
    emojis.pop();
  }
  return compose("", emojis);
}
