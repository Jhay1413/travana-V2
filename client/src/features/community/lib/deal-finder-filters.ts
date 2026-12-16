import type { DealFinderOwner } from "../types";

export const DEAL_FINDER_OWNER_OPTIONS: { value: DealFinderOwner; label: string }[] = [
  { value: "all", label: "All" },
  { value: "mine", label: "Mine" },
];

export function parseOwner(value: string | null | undefined): DealFinderOwner {
  return value === "mine" ? "mine" : "all";
}
