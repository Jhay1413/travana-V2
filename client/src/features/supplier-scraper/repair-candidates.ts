// Read-only view model for config.repairCandidates (see RepairCandidate on the server).
// Candidates are record-only: nothing here changes how a supplier is read. The hashed
// capture / org keys are only ever COUNTED, never shown.

export interface RepairCandidateRow {
  field: string;
  label: string;
  strategy: string;
  confirmations: number;
  misses: number;
  pages: number;
  agencies: number;
  lastSeenAt: string | null;
}

interface StoredCandidate {
  strategy?: unknown;
  confirmations?: unknown;
  misses?: unknown;
  captureKeys?: unknown;
  orgKeys?: unknown;
  lastSeenAt?: unknown;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const count = (v: unknown): number => (Array.isArray(v) ? v.length : 0);

export function fieldLabel(field: string): string {
  const words = field.replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : field;
}

export function summariseRepairCandidates(config: unknown): RepairCandidateRow[] {
  const stored = (config as { repairCandidates?: unknown } | null | undefined)?.repairCandidates;
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return [];
  const rows: RepairCandidateRow[] = [];
  for (const [field, list] of Object.entries(stored as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    for (const raw of list as StoredCandidate[]) {
      if (!raw || typeof raw !== "object") continue;
      rows.push({
        field,
        label: fieldLabel(field),
        strategy: typeof raw.strategy === "string" ? raw.strategy : "unknown",
        confirmations: num(raw.confirmations),
        misses: num(raw.misses),
        pages: count(raw.captureKeys),
        agencies: count(raw.orgKeys),
        lastSeenAt: typeof raw.lastSeenAt === "string" && !Number.isNaN(Date.parse(raw.lastSeenAt)) ? raw.lastSeenAt : null,
      });
    }
  }
  return rows.sort((a, b) => a.label.localeCompare(b.label) || b.confirmations - b.misses - (a.confirmations - a.misses));
}

// ─── Auto-repaired fields (config.repairedFields / config.repairRejected) ────
// Agreements a rule on probation needs before it is verified. Keep in step with
// PROBATION_MIN_AGREEMENTS in server/v2/modules/scraper/extraction/repair-candidates.ts.
export const PROBATION_AGREEMENTS_NEEDED = 3;

export interface RepairedFieldRow {
  field: string;
  label: string;
  promotedAt: string | null;
  onProbation: boolean;
  // The repair sits behind a hand-picked rule as a backup (the pick itself is never replaced).
  asBackup: boolean;
  agreements: number;
  successes: number;
  failures: number;
  rolledBack: number;
}

const validDate = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);

// One row per currently auto-repaired field, plus rows for fields that were rolled back and are
// no longer repaired (so a rollback stays visible). Counts only: rule hashes are never shown.
export function summariseRepairedFields(config: unknown): RepairedFieldRow[] {
  const cfg = (config ?? {}) as { repairedFields?: unknown; repairRejected?: unknown };
  const repaired = cfg.repairedFields && typeof cfg.repairedFields === "object" && !Array.isArray(cfg.repairedFields) ? (cfg.repairedFields as Record<string, unknown>) : {};
  const rejected = cfg.repairRejected && typeof cfg.repairRejected === "object" && !Array.isArray(cfg.repairRejected) ? (cfg.repairRejected as Record<string, unknown>) : {};
  const fields = new Set([...Object.keys(repaired), ...Object.keys(rejected)]);
  const rows: RepairedFieldRow[] = [];
  for (const field of fields) {
    const entry = repaired[field] as { promotedAt?: unknown; successes?: unknown; failures?: unknown; probation?: unknown; agreements?: unknown; asBackup?: unknown } | undefined;
    const list = rejected[field];
    rows.push({
      field,
      label: fieldLabel(field),
      promotedAt: entry && typeof entry === "object" ? validDate(entry.promotedAt) : null,
      onProbation: !!entry && typeof entry === "object" && entry.probation === true,
      asBackup: !!entry && typeof entry === "object" && entry.asBackup === true,
      agreements: entry && typeof entry === "object" ? num(entry.agreements) : 0,
      successes: entry && typeof entry === "object" ? num(entry.successes) : 0,
      failures: entry && typeof entry === "object" ? num(entry.failures) : 0,
      rolledBack: Array.isArray(list) ? list.length : 0,
    });
  }
  return rows.sort((a, b) => a.label.localeCompare(b.label));
}
