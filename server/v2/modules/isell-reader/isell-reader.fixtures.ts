import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The synthetic fixture page `name` (see __fixtures__/README.md). */
export function fixture(name: string): string {
  return readFileSync(join(__dirname, "__fixtures__", name), "utf8");
}
