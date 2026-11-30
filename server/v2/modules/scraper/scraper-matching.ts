import type { DeepLinkConfig, ScraperConfig } from './scraper-engine.types';
import type { ExtractionSpec } from './extraction/extraction.types';

// Pure URL -> supplier helpers. Several suppliers can share a host and differ
// only by path (TUI holidays vs TUI cruises on tui.co.uk), so a URL can match
// more than one active row; the MOST SPECIFIC one must win, never "whichever
// row the repository returned first".

interface MatchableRow {
  supplier_key: string;
  config: unknown;
}

function deepLinkOf(row: MatchableRow): DeepLinkConfig | undefined {
  const dl = (row.config as Partial<ScraperConfig> | null | undefined)?.deepLink;
  return dl && typeof dl === 'object' ? dl : undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

// A row with no hostIncludes is invisible to URL matching (the adopt-existing
// logic in resolveOrCreateForCapture treats it the same way). An empty
// pathIncludes is a catch-all for the host.
export function matchesDeepLink(dl: DeepLinkConfig | undefined, host: string, pathname: string): boolean {
  const hostIncludes = text(dl?.hostIncludes);
  if (!hostIncludes) return false;
  return host.includes(hostIncludes) && pathname.includes(text(dl?.pathIncludes));
}

// Most specific first: longest non-empty pathIncludes, then longest
// hostIncludes, then supplier_key ascending so the choice is deterministic.
export function pickMostSpecificMatch<T extends MatchableRow>(rows: readonly T[], host: string, pathname: string): T | undefined {
  let best: T | undefined;
  let bestRank: [number, number, string] | undefined;
  for (const row of rows) {
    const dl = deepLinkOf(row);
    if (!matchesDeepLink(dl, host, pathname)) continue;
    const rank: [number, number, string] = [text(dl?.pathIncludes).length, text(dl?.hostIncludes).length, row.supplier_key];
    if (!bestRank || compareRank(rank, bestRank) < 0) {
      best = row;
      bestRank = rank;
    }
  }
  return best;
}

// Negative when `a` is MORE specific than `b`.
function compareRank(a: [number, number, string], b: [number, number, string]): number {
  if (a[0] !== b[0]) return b[0] - a[0];
  if (a[1] !== b[1]) return b[1] - a[1];
  return a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0;
}

// Key of the spec archive entry (supplier_spec_archive.host_includes, free
// text, unique). A catch-all supplier keeps the legacy host-only key, so every
// existing archive row still resolves; a path-scoped supplier gets
// "host|path" so two suppliers on one host never read or overwrite each
// other's archived spec. Keyed by host+path, not supplier key, so a supplier
// recreated under a different key still finds its spec.
export function archiveKeyFor(dl: DeepLinkConfig | undefined): string {
  const host = text(dl?.hostIncludes);
  if (!host) return '';
  const path = text(dl?.pathIncludes);
  return path ? `${host}|${path}` : host;
}

// A cruise page being run through a spec that declares a package holiday
// (TUI cruises before the tui-cruise supplier exists in a database). Repair
// bookkeeping must skip these so a cruise page can never rewrite holiday rules.
const CRUISE_PATH_RE = /\/cruises?(\/|$)/i;

export function isCruisePageOnHolidaySpec(spec: ExtractionSpec, url: string): boolean {
  if (spec.packageType !== 'package-holiday') return false;
  try {
    return CRUISE_PATH_RE.test(new URL(url).pathname);
  } catch {
    return false;
  }
}
