import type { InviteOrgRole } from "@/features/invite/api/invite.api";
import { blankRow, validateRow, type InviteRow, type ValidationContext } from "./invite-rows";
import { canSentence } from "./team-permissions";
import { roleWithArticle } from "./team-roles";
import { splitName } from "./invite-name";

/** The "Works from" value that means a homeworker's own place rather than a shop. */
export const HOME_BASE = "home";

export interface InviteDraft {
  name: string;
  email: string;
  role: InviteOrgRole;
  /** A shop branch id, or HOME_BASE. */
  base: string;
}

const ROLE_ORDER: InviteOrgRole[] = ["branch_manager", "agent", "homeworker", "social_media_manager", "referral_agent"];

export const INVITE_ERROR_BASIC = "Add a name and a valid email address.";

/** Every role this person may invite, the design's order first (Manager, Agent, Homeworker). */
export function inviteRoleChips(allowed: readonly InviteOrgRole[]): InviteOrgRole[] {
  return ROLE_ORDER.filter((r) => allowed.includes(r));
}

export function initialDraft(allowed: readonly InviteOrgRole[], defaultShopId: string): InviteDraft {
  const role: InviteOrgRole = allowed.includes("agent") ? "agent" : (inviteRoleChips(allowed)[0] ?? "agent");
  return { name: "", email: "", role, base: role === "homeworker" ? HOME_BASE : defaultShopId };
}

/** Choosing Homeworker moves "Works from" to home; choosing another role moves it off home onto a shop. */
export function pickRole(d: InviteDraft, role: InviteOrgRole, defaultShopId: string): InviteDraft {
  if (role === "homeworker") return { ...d, role, base: HOME_BASE };
  return { ...d, role, base: d.base === HOME_BASE ? defaultShopId : d.base };
}

/** Choosing "From home" makes them a homeworker; choosing a shop turns a homeworker into an agent. */
export function pickBase(d: InviteDraft, base: string, allowed: readonly InviteOrgRole[]): InviteDraft {
  if (base === HOME_BASE) return allowed.includes("homeworker") ? { ...d, role: "homeworker", base } : d;
  if (d.role !== "homeworker") return { ...d, base };
  const role: InviteOrgRole = allowed.includes("agent") ? "agent" : (inviteRoleChips(allowed).find((r) => r !== "homeworker") ?? "agent");
  return { ...d, role, base };
}

/** "They get an email to set a password. As an agent they can: ..." */
export function inviteSentence(role: InviteOrgRole): string {
  return `They get an email to set a password. As ${roleWithArticle(role)} they can: ${canSentence([role])}.`;
}

export function draftToRow(d: InviteDraft): InviteRow {
  const { firstName, lastName } = splitName(d.name);
  return {
    ...blankRow(),
    first: firstName,
    last: lastName,
    email: d.email.trim(),
    role: d.role,
    branchId: d.role === "homeworker" ? "" : d.base === HOME_BASE ? "" : d.base,
  };
}

/** The first problem with the draft, or null when it can be sent. */
export function validateDraft(d: InviteDraft, ctx: ValidationContext): string | null {
  const email = d.email.trim();
  const emailLooksRight = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (!d.name.trim() || !emailLooksRight) return INVITE_ERROR_BASIC;
  const errors = validateRow(draftToRow(d), ctx, { requireNames: false });
  return errors.email ?? errors.role ?? errors.branch ?? errors.first ?? errors.last ?? null;
}
