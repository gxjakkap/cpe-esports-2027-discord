// A small RFC 4180 reader: Bun has no CSV parser, and rosters need nothing more. Pure, so tests can
// load it. Design: docs/feature/11-csv-import/requirement.md#file-format.

export interface CsvRecord {
  /** The file line the record starts on, from 1. */
  line: number;
  /** Untrimmed, with quotes removed. */
  fields: string[];
}

/** Splits `text` into records. Blank lines are skipped; their lines still count. */
export function parseCsv(text: string): { records: CsvRecord[] } | { error: string } {
  const src = text.startsWith("﻿") ? text.slice(1) : text;
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let start = 1;

  const endRecord = () => {
    fields.push(field);
    if (quoted || fields.length > 1 || field.trim() !== "") {
      records.push({ fields, line: start });
    }
    fields = [];
    field = "";
    quoted = false;
  };

  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' && field === "") {
      quoted = true;
      const opened = line;
      i += 1;
      for (;;) {
        if (i >= src.length) {
          return { error: `Line ${opened}: unclosed quote.` };
        }
        if (src[i] === '"') {
          if (src[i + 1] !== '"') {
            break;
          }
          i += 1;
        } else if (src[i] === "\n") {
          line += 1;
        }
        field += src[i];
        i += 1;
      }
      i += 1;
      if (i < src.length && !",\r\n".includes(src[i]!)) {
        return { error: `Line ${line}: unexpected text after a closing quote.` };
      }
    } else if (c === ",") {
      fields.push(field);
      field = "";
      i += 1;
    } else if (c === "\n" || (c === "\r" && src[i + 1] === "\n")) {
      endRecord();
      i += c === "\r" ? 2 : 1;
      line += 1;
      start = line;
    } else {
      field += c;
      i += 1;
    }
  }
  if (quoted || fields.length > 0 || field !== "") {
    endRecord();
  }
  return { records };
}
