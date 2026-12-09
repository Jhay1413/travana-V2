import { userRepository } from './user.repository';

/** A user's row is written at most once per window (per server process). */
export const LAST_ACTIVE_WINDOW_MS = 60_000;
const MAX_TRACKED_USERS = 10_000;

const lastWrite = new Map<string, number>();

function prune(now: number): void {
  for (const [id, at] of lastWrite) {
    if (now - at >= LAST_ACTIVE_WINDOW_MS) lastWrite.delete(id);
  }
}

export const userActivityService = {
  /**
   * Records that an authenticated user just made a request. Fire-and-forget:
   * returns immediately, never throws, and a failed write is only logged.
   */
  touch(userId: string | null | undefined, now: Date = new Date()): void {
    if (!userId) return;
    const nowMs = now.getTime();
    const previous = lastWrite.get(userId);
    if (previous !== undefined && nowMs - previous < LAST_ACTIVE_WINDOW_MS) return;
    if (lastWrite.size >= MAX_TRACKED_USERS) prune(nowMs);
    lastWrite.set(userId, nowMs);
    try {
      userRepository.touchLastActive(userId, now).catch((err: unknown) => {
        console.error('[user-activity] last_active_at write failed:', err);
      });
    } catch (err) {
      console.error('[user-activity] last_active_at write failed:', err);
    }
  },

  /** Test helper: forget all throttle state. */
  resetThrottle(): void {
    lastWrite.clear();
  },
};
