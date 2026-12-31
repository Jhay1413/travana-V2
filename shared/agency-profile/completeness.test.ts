import { describe, it, expect } from "vitest";
import type { AgencyProfileData } from "./agency-profile.contract";
import { profileCompleteness } from "./completeness";

function data(filled: boolean): AgencyProfileData {
  const v = filled ? "x" : null;
  return {
    name: "Acme",
    slug: "acme",
    brandColor: null,
    logoUrl: v,
    settings: {
      profile: { companyNumber: v, vatNumber: v, abta: v, atol: v, whatsappNumber: v, emergencyPhone: v, about: v },
      branding: { iconUrl: v },
      social: { facebook: null, instagram: v },
      legal: { termsUrl: v, privacyUrl: v },
    },
  } as AgencyProfileData;
}

describe("profileCompleteness", () => {
  it("is 0% with all twelve missing, in the design's order", () => {
    const result = profileCompleteness(data(false));
    expect(result).toMatchObject({ pct: 0, done: 0, total: 12 });
    expect(result.missing.map((m) => m.label)).toEqual([
      "Main logo", "Square icon", "Company number", "VAT number", "ABTA number", "ATOL number",
      "WhatsApp number", "Emergency number", "Social links", "Terms and conditions", "Privacy policy",
      "About your business",
    ]);
    expect(result.tabMissing).toEqual({ brand: true, details: true, contact: true, legal: true });
  });

  it("is 100% when everything is filled; either Facebook or Instagram counts", () => {
    const result = profileCompleteness(data(true));
    expect(result).toMatchObject({ pct: 100, done: 12, missing: [] });
    expect(result.tabMissing).toEqual({ brand: false, details: false, contact: false, legal: false });
  });

  it("flags only the tab with a gap and rounds the percentage", () => {
    const d = data(true);
    d.settings.legal.termsUrl = null;
    const result = profileCompleteness(d);
    expect(result).toMatchObject({ pct: 92, done: 11 });
    expect(result.tabMissing).toEqual({ brand: false, details: false, contact: false, legal: true });
  });
});
