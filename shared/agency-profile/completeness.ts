import type { AgencyProfileData } from "./agency-profile.contract";

export const COMPLETENESS_TABS = ["brand", "details", "contact", "legal"] as const;
export type CompletenessTab = (typeof COMPLETENESS_TABS)[number];

export interface CompletenessItem {
  key: string;
  label: string;
  tab: CompletenessTab;
}

export interface ProfileCompleteness {
  pct: number;
  done: number;
  total: number;
  missing: CompletenessItem[];
  tabMissing: Record<CompletenessTab, boolean>;
}

type Check = CompletenessItem & { filled: (data: AgencyProfileData) => boolean };

const has = (value: string | null | undefined) => Boolean(value?.trim());

/** The design's twelve checks, in the design's order (the header names the first three missing). */
const CHECKS: readonly Check[] = [
  { key: "logo", label: "Main logo", tab: "brand", filled: (d) => has(d.logoUrl) },
  { key: "icon", label: "Square icon", tab: "brand", filled: (d) => has(d.settings.branding.iconUrl) },
  { key: "companyNumber", label: "Company number", tab: "details", filled: (d) => has(d.settings.profile.companyNumber) },
  { key: "vatNumber", label: "VAT number", tab: "details", filled: (d) => has(d.settings.profile.vatNumber) },
  { key: "abta", label: "ABTA number", tab: "details", filled: (d) => has(d.settings.profile.abta) },
  { key: "atol", label: "ATOL number", tab: "details", filled: (d) => has(d.settings.profile.atol) },
  { key: "whatsappNumber", label: "WhatsApp number", tab: "contact", filled: (d) => has(d.settings.profile.whatsappNumber) },
  { key: "emergencyPhone", label: "Emergency number", tab: "contact", filled: (d) => has(d.settings.profile.emergencyPhone) },
  {
    key: "social",
    label: "Social links",
    tab: "contact",
    filled: (d) => has(d.settings.social.facebook) || has(d.settings.social.instagram),
  },
  { key: "termsUrl", label: "Terms and conditions", tab: "legal", filled: (d) => has(d.settings.legal.termsUrl) },
  { key: "privacyUrl", label: "Privacy policy", tab: "legal", filled: (d) => has(d.settings.legal.privacyUrl) },
  { key: "about", label: "About your business", tab: "details", filled: (d) => has(d.settings.profile.about) },
];

export function profileCompleteness(data: AgencyProfileData): ProfileCompleteness {
  const missing = CHECKS.filter((c) => !c.filled(data)).map(({ key, label, tab }) => ({ key, label, tab }));
  const total = CHECKS.length;
  const done = total - missing.length;
  const tabMissing: Record<CompletenessTab, boolean> = { brand: false, details: false, contact: false, legal: false };
  for (const item of missing) tabMissing[item.tab] = true;
  return { pct: Math.round((done / total) * 100), done, total, missing, tabMissing };
}
