const LONDON_HOUR = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "numeric", hourCycle: "h23" });

/** The hour (0-23) in London. */
export function londonHour(d: Date): number {
  return Number(LONDON_HOUR.format(d));
}

/** Morning before 12, afternoon before 18, else evening. */
export function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** The first word of a full name; empty when there is no name. */
export function firstNameOf(fullName: string | null | undefined): string {
  return (fullName ?? "").trim().split(/\s+/)[0] ?? "";
}

/** "Good morning, James" (London time); just "Good morning" when the name is unknown. */
export function greetingText(now: Date, fullName: string | null | undefined): string {
  const greeting = greetingForHour(londonHour(now));
  const first = firstNameOf(fullName);
  return first ? `${greeting}, ${first}` : greeting;
}
