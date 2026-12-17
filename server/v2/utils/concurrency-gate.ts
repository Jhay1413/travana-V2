/**
 * Limits how many async tasks run at once (e.g. database queries of one request, so a single request cannot take every pool
 * connection). A task that finishes hands its slot straight to the next waiting one, so the limit is never exceeded.
 */
export function createGate(limit: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else active += 1;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}
