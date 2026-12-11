/** Structural equality for plain JSON-like values (object key order does not matter). */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => sameValue(item, b[i]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left).filter((k) => left[k] !== undefined);
  const otherKeys = Object.keys(right).filter((k) => right[k] !== undefined);
  if (keys.length !== otherKeys.length) return false;
  return keys.every((k) => sameValue(left[k], right[k]));
}

/** A draft is dirty when it differs from what was last saved (or loaded). */
export function isDirty(saved: unknown, draft: unknown): boolean {
  return !sameValue(saved, draft);
}

/** Registry of the editors that currently hold unsaved changes. Returns the same set when nothing changed. */
export function withDirtyFlag(current: ReadonlySet<string>, key: string, dirty: boolean): ReadonlySet<string> {
  if (current.has(key) === dirty) return current;
  const next = new Set(current);
  if (dirty) next.add(key);
  else next.delete(key);
  return next;
}

export function anyDirty(current: ReadonlySet<string>): boolean {
  return current.size > 0;
}
