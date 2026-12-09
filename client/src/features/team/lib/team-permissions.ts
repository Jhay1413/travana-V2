import { isPageRole } from "./team-roles";

/**
 * The five permissions that have real behaviour behind them, read-only. A cell is a full tick, or empty;
 * where the truth is partial the cell is empty and carries a short note ("Own shop") plus a phrase for
 * the invite sentence. Values follow how the app behaves today (checked against the server scope rules).
 */
export const PERMISSION_KEYS = ["quotes", "allBookings", "targets", "export", "team"] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export const PERMISSION_LABEL: Record<PermissionKey, string> = {
  quotes: "Create and edit quotes",
  allBookings: "See every booking in the agency",
  targets: "Set targets",
  export: "Export data",
  team: "Manage team and roles",
};

export const PERMISSION_HELP: Record<PermissionKey, string> = {
  quotes: "In their own shop",
  allBookings: "Not just their own",
  targets: "For people and shops",
  export: "Reports and lists",
  team: "Invite, remove and change access",
};

export interface PermissionCell {
  allowed: boolean;
  /** Two or three grey words under an empty cell when the truth is partial. */
  note?: string;
  /** Wording for "As an agent they can: ..." when the cell is partial. */
  phrase?: string;
}

const YES: PermissionCell = { allowed: true };
const NO: PermissionCell = { allowed: false };
const partial = (note: string, phrase: string): PermissionCell => ({ allowed: false, note, phrase });

/** Roles that get a column in the matrix, in display order. */
export const MATRIX_COLUMNS = ["org_admin", "branch_manager", "agent", "homeworker", "social_media_manager"] as const;
export type MatrixColumn = (typeof MATRIX_COLUMNS)[number];

export const ROLE_CELLS: Record<MatrixColumn, Record<PermissionKey, PermissionCell>> = {
  org_admin: { quotes: YES, allBookings: YES, targets: YES, export: YES, team: YES },
  branch_manager: {
    quotes: YES,
    allBookings: partial("Own shop", "see every booking in their shop"),
    targets: partial("Own agents", "set targets for agents in their shop"),
    export: partial("Reports, operators", "export reports and the tour-operator list"),
    team: partial("Invite agents", "invite agents to their shop"),
  },
  agent: {
    quotes: YES,
    allBookings: partial("Own shop", "see every booking in their shop"),
    targets: NO,
    export: partial("Tour operators", "export the tour-operator list"),
    team: NO,
  },
  homeworker: {
    quotes: YES,
    allBookings: partial("Own deals", "see their own deals"),
    targets: partial("Own target", "set their own target"),
    export: partial("Tour operators", "export the tour-operator list"),
    team: NO,
  },
  social_media_manager: {
    quotes: partial("Social only", "create social quotes"),
    allBookings: partial("Read only", "read every booking but not change it"),
    targets: NO,
    export: NO,
    team: NO,
  },
};

export interface PermissionRow {
  key: PermissionKey;
  label: string;
  help: string;
  allowed: boolean;
  note?: string;
  phrase?: string;
}

const NONE: PermissionCell = NO;

function isMatrixColumn(role: string): role is MatrixColumn {
  return (MATRIX_COLUMNS as readonly string[]).includes(role);
}

/** One cell for a role. Unknown roles and referral partners can do none of the five. */
export function cellFor(role: string | null | undefined, key: PermissionKey): PermissionCell {
  return role && isMatrixColumn(role) ? ROLE_CELLS[role][key] : NONE;
}

/**
 * The five rows for someone holding one or more roles. A full tick in any role wins; otherwise the first
 * partial note found is kept.
 */
export function permissionRows(roles: readonly (string | null | undefined)[]): PermissionRow[] {
  const held = roles.filter((r): r is string => !!r && isPageRole(r));
  return PERMISSION_KEYS.map((key) => {
    const cells = held.map((r) => cellFor(r, key));
    const full = cells.some((c) => c.allowed);
    const part = cells.find((c) => c.note);
    return {
      key,
      label: PERMISSION_LABEL[key],
      help: PERMISSION_HELP[key],
      allowed: full,
      ...(!full && part ? { note: part.note, phrase: part.phrase } : {}),
    };
  });
}

/** "create and edit quotes, set targets for their own shop" for the invite card. */
export function canSentence(roles: readonly (string | null | undefined)[]): string {
  const parts = permissionRows(roles)
    .map((r) => (r.allowed ? r.label.toLowerCase() : (r.phrase ?? "")))
    .filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : "use the referral hub only";
}
