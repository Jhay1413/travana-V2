/** The ids of accounts being disconnected right now. Several can be in flight; each finishing only touches its own id. */
export type RemovingIds = ReadonlySet<string>;

export function addRemoving(ids: RemovingIds, id: string): RemovingIds {
  return new Set(ids).add(id);
}

export function dropRemoving(ids: RemovingIds, id: string): RemovingIds {
  const next = new Set(ids);
  next.delete(id);
  return next;
}
