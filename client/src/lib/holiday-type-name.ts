/**
 * One normaliser for holiday type names, so every place that branches on a lookup name agrees:
 * trimmed, lower-cased, with runs of whitespace collapsed to one space.
 */
export function normaliseHolidayTypeName(name: string | null | undefined): string {
  return (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}
