// List parameters of the Community posts feed (?dests=...&board=...&from=...). A list travels as ONE comma-separated value, so a
// value that contains a comma ("Majorca, Alcudia") is escaped: "," as "\," and "\" as "\\". The client builds the query with
// joinListParam and the server reads it with splitListParam; a repeated key (?dests=a&dests=b) is also accepted, each one value
// (run through unescapeListValue so both spellings agree).

/** One value with "\" and "," escaped, ready to sit inside a comma-separated list parameter. */
export function escapeListValue(value: string): string {
  return value.replace(/[\\,]/g, (c) => `\\${c}`);
}

/** Undoes escapeListValue: "\," is a comma and "\\" a backslash; any other backslash is kept as it is. */
export function unescapeListValue(value: string): string {
  return value.replace(/\\([\\,])/g, "$1");
}

/** Values -> one list parameter value ("a,b\,c"): each value escaped, joined with commas. Blank values are dropped. */
export function joinListParam(values: readonly string[]): string {
  return values
    .map((v) => v.trim())
    .filter(Boolean)
    .map(escapeListValue)
    .join(",");
}

/**
 * One list parameter value -> its values. Splits on commas that are not escaped (a comma after an even run of backslashes is a
 * separator, so "a\\,b" is "a\" and "b"), then unescapes, trims and drops blanks. Repeats are kept (the caller decides).
 */
export function splitListParam(raw: string): string[] {
  const parts: string[] = [];
  let current = "";
  for (let i = 0; i < raw.length; i += 1) {
    const char = raw[i];
    const next = raw[i + 1];
    if (char === "\\" && (next === "," || next === "\\")) {
      current += next;
      i += 1;
    } else if (char === ",") {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}
