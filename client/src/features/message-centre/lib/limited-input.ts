/** Cut text to at most `max` characters without splitting an emoji (surrogate pair) in half. */
export function limitText(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/** "42 of 60", or "42 of 1,024 characters" when a unit is given. */
export function counterText(count: number, max: number, unit?: string): string {
  const base = `${count.toLocaleString("en-GB")} of ${max.toLocaleString("en-GB")}`;
  return unit ? `${base} ${unit}` : base;
}
