/**
 * Runs async jobs one after another per key, in the order they were queued; different keys do not wait for each other.
 * A failed job does not stop the ones behind it. Used so a quick "mark unread" can never be overtaken by the "mark read"
 * sent when the row was opened: the server always ends in the state of the LAST action the user took.
 */
export function createKeyedSerialQueue() {
  const tails = new Map<string, Promise<unknown>>();
  return {
    run<T>(key: string, job: () => Promise<T>): Promise<T> {
      const previous = tails.get(key) ?? Promise.resolve();
      const result = previous.then(job, job);
      const tail = result.then(
        () => undefined,
        () => undefined,
      );
      tails.set(key, tail);
      void tail.then(() => {
        if (tails.get(key) === tail) tails.delete(key);
      });
      return result;
    },
  };
}
