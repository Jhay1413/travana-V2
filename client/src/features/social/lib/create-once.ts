/**
 * Runs an async "create" at most once at a time. Callers that arrive while it is in flight share the same promise
 * (so two quick Save / Schedule activations make one row); a success is remembered and reused; a failure is
 * forgotten so the next call creates again.
 */
export interface CreateOnce<T> {
  run: (create: () => Promise<T>) => Promise<T>;
  /** Forgets any remembered result (a different post was opened). */
  reset: () => void;
}

export function createOnce<T>(): CreateOnce<T> {
  let pending: Promise<T> | null = null;
  return {
    run(create) {
      if (!pending) {
        const attempt: Promise<T> = create().catch((err: unknown) => {
          if (pending === attempt) pending = null;
          throw err;
        });
        pending = attempt;
      }
      return pending;
    },
    reset() {
      pending = null;
    },
  };
}
