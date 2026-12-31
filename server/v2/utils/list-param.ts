import { z } from "zod";
import { splitListParam, unescapeListValue } from "@shared/community/community-list-param";

const MAX_LIST_VALUES = 50;

/**
 * A list parameter: "a,b" (comma separated; a literal comma in a value is "\," and a backslash "\\", see
 * shared/community/community-list-param.ts) or a repeated key (?dests=a&dests=b, each one value). Values are trimmed, blanks
 * dropped, repeats removed; each at most 100 characters, at most 50 values.
 */
export function listOf<T extends string = string>(allowed?: readonly T[]) {
  return z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((raw) => {
      if (raw === undefined) return [] as string[];
      // "a,b\,c" is two values (a comma inside a value is escaped as "\,", a backslash as "\\"); a repeated key is one value each.
      const parts = Array.isArray(raw) ? raw.map(unescapeListValue) : splitListParam(raw);
      return Array.from(new Set(parts.map((p) => p.trim()).filter(Boolean)));
    })
    .refine((values) => values.length <= MAX_LIST_VALUES && values.every((v) => v.length <= 100), "Too many or too long filter values")
    .refine((values) => !allowed || values.every((v) => (allowed as readonly string[]).includes(v)), "Unknown filter value")
    .transform((values) => values as T[]);
}
