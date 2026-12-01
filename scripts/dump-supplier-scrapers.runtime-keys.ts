// Live runtime state kept in a supplier's config JSONB. It is data about how the system has been behaving, not
// seed content, so the dump script must never copy it into scripts/seed-data/supplier-scrapers.ts:
//  - repairCandidates / repairedFields / repairRejected / repairRollbacks: AI auto-repair bookkeeping (hashes and counters);
//  - aiEmpty: per-field streaks of "the AI answered but nothing verified came back" (hashed page keys).
// A PROMOTED RULE ITSELF (or a backup attached behind a picked rule) stays in extraction.fields: it is part of the spec.
export const RUNTIME_CONFIG_KEYS: readonly string[] = ["repairCandidates", "repairedFields", "repairRejected", "repairRollbacks", "aiEmpty"];

export function omitRuntimeConfigKeys(config: unknown): unknown {
  if (!config || typeof config !== "object" || Array.isArray(config)) return config;
  return Object.fromEntries(Object.entries(config as Record<string, unknown>).filter(([k]) => !RUNTIME_CONFIG_KEYS.includes(k)));
}
