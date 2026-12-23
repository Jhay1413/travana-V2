/**
 * Tailwind classes that make user-entered text wrap instead of spilling out of its box.
 * `[overflow-wrap:anywhere]` breaks long URLs / unbroken strings (and, unlike `break-words`, lowers the
 * element's min-content size so flex/grid parents can shrink). Use it alone, not paired with `break-words`.
 */
export const WRAP_TEXT = "[overflow-wrap:anywhere]";

/** `WRAP_TEXT` plus rules for the HTML a rich-text note can contain (links, code blocks, tables, images). */
export const WRAP_RICH_TEXT = [
  WRAP_TEXT,
  "[&_a]:[overflow-wrap:anywhere]",
  "[&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:whitespace-pre-wrap",
  "[&_code]:[overflow-wrap:anywhere]",
  "[&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto",
  "[&_img]:h-auto [&_img]:max-w-full",
].join(" ");
