import { isNavItem, type NavItem, type NavSection } from "@/config/nav";

export function isActive(currentPath: string, currentSearch: string, itemPath: string): boolean {
  const [path, query] = itemPath.split("?");
  if (query) {
    const itemParams = new URLSearchParams(query);
    const currentParams = new URLSearchParams(currentSearch);
    let match = true;
    itemParams.forEach((v, k) => {
      if (currentParams.get(k) !== v) match = false;
    });
    if (!match) return false;
    return currentPath === (path || "/");
  }
  if (itemPath === "/") return currentPath === "/" && !currentSearch;
  return currentPath === itemPath || currentPath.startsWith(itemPath + "/");
}

export function collectLeafItems(entries: Array<NavItem | NavSection>): NavItem[] {
  const leaves: NavItem[] = [];
  for (const entry of entries) {
    if (isNavItem(entry)) {
      leaves.push(entry);
    } else {
      leaves.push(...collectLeafItems(entry.items));
    }
  }
  return leaves;
}

/**
 * The INNERMOST labelled section whose items contain the current route (for the accordion default). The caller opens it and
 * every labelled section around it (ancestorChain), so a deep link to Settings > Sales shows both open.
 */
export function findActiveSectionId(
  entries: Array<NavItem | NavSection>,
  currentPath: string,
  currentSearch: string,
): string | null {
  for (const entry of entries) {
    if (isNavItem(entry)) continue;
    // Look deeper first: a nested labelled section that holds the page is more specific than this one.
    const nested = findActiveSectionId(entry.items, currentPath, currentSearch);
    if (nested) return nested;
    if (entry.label) {
      const leaves = collectLeafItems(entry.items);
      if (leaves.some((it) => isActive(currentPath, currentSearch, it.path))) return entry.id;
    }
  }
  return null;
}

// Map each labelled section id -> its nearest labelled-section ancestor (or null
// for top level). Used so the accordion only collapses same-level siblings,
// never a parent. Unlabelled sections are transparent (don't change parentage).
export function buildSectionParentMap(
  entries: Array<NavItem | NavSection>,
  parent: string | null = null,
  map: Map<string, string | null> = new Map(),
): Map<string, string | null> {
  for (const entry of entries) {
    if (isNavItem(entry)) continue;
    if (entry.label) {
      map.set(entry.id, parent);
      buildSectionParentMap(entry.items, entry.id, map);
    } else {
      buildSectionParentMap(entry.items, parent, map);
    }
  }
  return map;
}

/** The section itself, then each labelled section around it, innermost first. */
export function ancestorChain(id: string, parentMap: Map<string, string | null>): string[] {
  const chain: string[] = [];
  let cur: string | null = id;
  while (cur) {
    chain.push(cur);
    cur = parentMap.get(cur) ?? null;
  }
  return chain;
}
