import { z } from "zod";
import { ISELL_MODES, ISELL_PAUSE_REASONS, ISELL_PLATFORM_LIMITS } from "@shared/isell-check/isell-settings.contract";
import { ISELL_READER_LIMITS } from "@shared/isell-check/isell-reader.contract";

// Every body is .strict(): an unknown key (a "password", a "secret", anything) is a 400, never silently ignored. Travana
// never accepts an iSell password in any field of any endpoint.

const orgParams = z.object({ id: z.string().uuid() });

export const isellOrgParamsValidator = z.object({ params: orgParams });

export const isellModeValidator = z.object({
  params: orgParams,
  body: z.object({ mode: z.enum(ISELL_MODES, { errorMap: () => ({ message: "mode must be off, byo_grok or platform" }) }) }).strict(),
});

export const isellUpdateValidator = z.object({
  params: orgParams,
  body: z
    .object({
      // The NAME of the agency's entry in the Grok vault. Blank or null clears it.
      vaultLabel: z.string().trim().max(ISELL_PLATFORM_LIMITS.vaultLabelMax, `The vault label can be up to ${ISELL_PLATFORM_LIMITS.vaultLabelMax} characters`).nullable().optional(),
      dailyCap: z.number().int("The daily cap must be a whole number").min(1, "The daily cap must be at least 1").max(ISELL_PLATFORM_LIMITS.maxDailyCap).optional(),
    })
    .strict()
    .refine((b) => b.vaultLabel !== undefined || b.dailyCap !== undefined, { message: "Provide a vault label or a daily cap" }),
});

export const isellPauseValidator = z.object({
  params: orgParams,
  body: z.object({ reason: z.enum(ISELL_PAUSE_REASONS, { errorMap: () => ({ message: "reason must be needs_mfa, bad_login, captcha, locked, site_changed or wrong_agency" }) }) }).strict(),
});

// iSell reader credentials. The ONLY endpoints that ever accept an iSell password, and they never return it.
const credentialsBody = z
  .object({
    username: z.string().trim().min(1, "Enter the iSell username").max(ISELL_READER_LIMITS.usernameMax, "The iSell username is too long"),
    // Not trimmed: a password may legitimately start or end with a space.
    password: z.string().min(1, "Enter the iSell password").max(ISELL_READER_LIMITS.passwordMax, "The iSell password is too long"),
  })
  .strict();

/** Owner: the agency is the caller's own, so there is no :id. */
export const isellOwnerCredentialsValidator = z.object({ body: credentialsBody });

/** Super Admin: any agency, by :id. */
export const isellCredentialsValidator = z.object({ params: orgParams, body: credentialsBody });
