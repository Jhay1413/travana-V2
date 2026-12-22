export interface PollOptions {
  attempts: number;
  delayMs: number;
  /** Replaced in tests so no real time passes. */
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Asks again until the answer is good enough: after a Stripe Checkout the plan only turns live when Stripe's webhook has
 * arrived, so the page re-reads the overview for a short while. Returns the first good value, or null when it never
 * came. A failed read counts as "not yet", not as the end.
 */
export async function pollUntil<T>(read: () => Promise<T>, isDone: (value: T) => boolean, { attempts, delayMs, sleep = realSleep }: PollOptions): Promise<T | null> {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const value = await read();
      if (isDone(value)) return value;
    } catch {
      // try again
    }
    if (i < attempts - 1) await sleep(delayMs);
  }
  return null;
}
