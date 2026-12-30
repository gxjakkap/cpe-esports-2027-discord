import { describe, expect, it } from "vitest";

import { parseCsv } from "../lib/csv";

describe(parseCsv, () => {
  it("splits plain rows and numbers their lines", () => {
    expect(parseCsv("a,b\n1,2\n")).toStrictEqual({
      records: [
        { fields: ["a", "b"], line: 1 },
        { fields: ["1", "2"], line: 2 },
      ],
    });
  });

  it("accepts CRLF, a BOM and a missing final newline", () => {
    expect(parseCsv("﻿a,b\r\n1,2")).toStrictEqual({
      records: [
        { fields: ["a", "b"], line: 1 },
        { fields: ["1", "2"], line: 2 },
      ],
    });
  });

  it("keeps empty fields", () => {
    expect(parseCsv("a,,c\n,,\n")).toStrictEqual({
      records: [
        { fields: ["a", "", "c"], line: 1 },
        { fields: ["", "", ""], line: 2 },
      ],
    });
  });

  it("skips blank lines but keeps counting them", () => {
    expect(parseCsv("a\n\n  \r\nb\n")).toStrictEqual({
      records: [
        { fields: ["a"], line: 1 },
        { fields: ["b"], line: 4 },
      ],
    });
  });

  it("reads quoted commas, escaped quotes and Thai", () => {
    expect(parseCsv('"x, y","say ""hi""",กันต์\n')).toStrictEqual({
      records: [{ fields: ["x, y", 'say "hi"', "กันต์"], line: 1 }],
    });
  });

  it("gives a multi-line record its first line", () => {
    expect(parseCsv('a\n"two\r\nlines"\nb\n')).toStrictEqual({
      records: [
        { fields: ["a"], line: 1 },
        { fields: ["two\r\nlines"], line: 2 },
        { fields: ["b"], line: 4 },
      ],
    });
  });

  it("keeps a quote inside an unquoted field as text", () => {
    expect(parseCsv('a"b\n')).toStrictEqual({ records: [{ fields: ['a"b'], line: 1 }] });
  });

  it("rejects an unclosed quote at the line it opened", () => {
    expect(parseCsv('a\n"open\nmore\n')).toStrictEqual({ error: "Line 2: unclosed quote." });
  });

  it("rejects text after a closing quote", () => {
    expect(parseCsv('"a"b,c\n')).toStrictEqual({
      error: "Line 1: unexpected text after a closing quote.",
    });
  });

  it("returns no records for an empty file", () => {
    expect(parseCsv("")).toStrictEqual({ records: [] });
    expect(parseCsv("﻿\n\n")).toStrictEqual({ records: [] });
  });
});
