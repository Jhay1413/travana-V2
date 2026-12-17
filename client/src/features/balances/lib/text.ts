/** "1 booking" / "2 bookings". */
export function pluralise(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
