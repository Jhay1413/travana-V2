/** A parent that already exists (id) or one created earlier in the same import (key). */
export type ImportRef = { id: string } | { key: string };

export interface ImportPlan {
  countries: { key: string; name: string; code: string | null; currency: string | null }[];
  destinations: { key: string; parent: ImportRef | null; name: string; type: string | null }[];
  resorts: { key: string; parent: ImportRef | null; name: string; transferMinutes: number | null }[];
  hotels: { parent: ImportRef | null; name: string; starRating: number | null }[];
}

export interface ExistingPlaces {
  countries: { id: string; name: string }[];
  destinations: { id: string; parentId: string | null; name: string }[];
  resorts: { id: string; parentId: string | null; name: string }[];
  hotels: { id: string; parentId: string | null; name: string }[];
}

export interface ImportCommitResult {
  countries: string[];
  destinations: string[];
  resorts: string[];
  hotels: string[];
}
