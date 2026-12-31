/** One option of a facet list: the value and how many rows match it. */
export interface FacetValue {
  value: string;
  count: number;
}

/** Most rows first, then name. */
export const sortFacet = (a: FacetValue, b: FacetValue) => b.count - a.count || a.value.localeCompare(b.value);

/** Values the caller filtered on stay listed (count 0) even when nothing matches them, so they can be unticked. */
export function withSelected(values: FacetValue[], selected: readonly string[], caseInsensitive = false): FacetValue[] {
  const key = (v: string) => (caseInsensitive ? v.trim().toLowerCase() : v);
  const known = new Set(values.map((v) => key(v.value)));
  const missing = selected.filter((s) => !known.has(key(s))).map((value) => ({ value, count: 0 }));
  return [...values, ...missing].sort(sortFacet);
}
