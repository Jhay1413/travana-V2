export interface CoverRow {
  id: string;
  url: string | null;
  position: number;
  isPrimary: boolean | null;
}

export interface CoverUpdate {
  id: string;
  position: number;
  isPrimary: boolean;
}

/**
 * Plan for making the image with `url` the cover of a gallery already sorted by position: it goes to the
 * front with the primary flag, everything else keeps its relative order and loses the flag. Only rows whose
 * position or flag actually changes are returned. Null when no row has that URL (the first match wins when
 * several do).
 */
export function planCoverMove(rows: readonly CoverRow[], url: string): CoverUpdate[] | null {
  const target = rows.find((row) => row.url === url);
  if (!target) return null;
  const ordered = [target, ...rows.filter((row) => row.id !== target.id)];
  const updates: CoverUpdate[] = [];
  ordered.forEach((row, index) => {
    const isPrimary = row.id === target.id;
    if (row.position === index && (row.isPrimary === true) === isPrimary) return;
    updates.push({ id: row.id, position: index, isPrimary });
  });
  return updates;
}
