import { describe, expect, it } from "vitest";
import { agencyProfilePatchSchema, type AgencyProfileData } from "@shared/agency-profile/agency-profile.contract";
import { profileCompleteness } from "@shared/agency-profile/completeness";
import {
  buildPatch,
  findSaveProblem,
  IMAGE_SLOT_FIELDS,
  isDirty,
  normaliseColourInput,
  normaliseSlugInput,
  rebaseDraft,
  setField,
  toFormState,
  toProfileData,
  settleUploads,
} from "./profile-form";

function data(overrides: Partial<AgencyProfileData> = {}): AgencyProfileData {
  const empty = toProfileData(toFormState(blank));
  return { ...empty, name: "Tinas Travel", slug: "tinas", brandColor: null, ...overrides };
}

const blank: AgencyProfileData = {
  name: "Tinas Travel",
  slug: "tinas",
  brandColor: null,
  logoUrl: null,
  settings: {
    profile: {} as AgencyProfileData["settings"]["profile"],
    branding: {} as AgencyProfileData["settings"]["branding"],
    social: {} as AgencyProfileData["settings"]["social"],
    legal: {} as AgencyProfileData["settings"]["legal"],
  },
};

const saved = toFormState(blank);

describe("toFormState", () => {
  it("shows unset colours and font as the ones used in their place, and is not dirty", () => {
    expect(saved.brandColor).toBe("");
    expect(saved["branding.buttonColor"]).toBe("#DE7621");
    expect(saved["branding.textColor"]).toBe("#1B2433");
    expect(saved["branding.headingFont"]).toBe("poppins");
    expect(saved["profile.phone"]).toBe("");
    expect(isDirty(saved, saved)).toBe(false);
  });
});

describe("buildPatch", () => {
  it("is empty when nothing changed, including spacing and colour case", () => {
    const draft = setField(setField(saved, "name", " Tinas Travel "), "branding.buttonColor", "#de7621");
    expect(buildPatch(saved, draft)).toEqual({});
    expect(isDirty(saved, draft)).toBe(false);
  });

  it("sends only changed fields, nested by section", () => {
    let draft = setField(saved, "profile.abta", "P1234 ");
    draft = setField(draft, "branding.headingFont", "inter");
    draft = setField(draft, "legal.termsUrl", "https://example.com/t");
    draft = setField(draft, "social.facebook", "https://facebook.com/x");
    draft = setField(draft, "slug", "tinas-travel");
    const patch = buildPatch(saved, draft);
    expect(patch).toEqual({
      slug: "tinas-travel",
      settings: {
        profile: { abta: "P1234" },
        branding: { headingFont: "inter" },
        legal: { termsUrl: "https://example.com/t" },
        social: { facebook: "https://facebook.com/x" },
      },
    });
    expect(agencyProfilePatchSchema.safeParse(patch).success).toBe(true);
  });

  it("sends a cleared field and a removed image as null", () => {
    const before = toFormState(data({ logoUrl: "/logo.png" }));
    const stored = setField(before, "profile.about", "Hello");
    const draft = setField(setField(stored, "profile.about", "  "), "logoUrl", "");
    expect(buildPatch(stored, draft)).toEqual({ logoUrl: null, settings: { profile: { about: null } } });
  });

  it("maps every image slot to its place in the body", () => {
    let draft = saved;
    for (const [slot, key] of Object.entries(IMAGE_SLOT_FIELDS)) draft = setField(draft, key, `/${slot}`);
    expect(buildPatch(saved, draft)).toEqual({
      logoUrl: "/logo",
      settings: {
        branding: {
          logoDarkUrl: "/logoDark",
          iconUrl: "/icon",
          emailHeaderUrl: "/emailHeader",
          shareImageUrl: "/shareImage",
          badgeUrl: "/badge",
        },
      },
    });
  });
});

describe("findSaveProblem", () => {
  const check = (draft: typeof saved) => findSaveProblem(draft, buildPatch(saved, draft));

  it("names the bad colour codes in the design's words", () => {
    const draft = setField(setField(saved, "brandColor", "#12"), "branding.textColor", "");
    expect(check(draft)).toEqual({ message: "Check the colour codes: main colour, text colour.", tab: "brand" });
  });

  it("applies the server's rules and points at the tab", () => {
    expect(check(setField(saved, "name", " "))).toEqual({ message: "Trading name is required", tab: "details" });
    expect(check(setField(saved, "profile.companyNumber", "123"))?.tab).toBe("details");
    expect(check(setField(saved, "legal.termsUrl", "nope"))?.tab).toBe("legal");
  });

  it("passes a good draft", () => {
    expect(check(setField(saved, "profile.companyNumber", "0123 4567"))).toBeNull();
  });
});

describe("rebaseDraft", () => {
  it("keeps edits and takes the server's value for untouched fields", () => {
    const draft = setField(saved, "profile.tagline", "Mine");
    const next = setField(setField(saved, "profile.tagline", "Theirs"), "profile.town", "Durham");
    const merged = rebaseDraft(saved, draft, next);
    expect(merged["profile.tagline"]).toBe("Mine");
    expect(merged["profile.town"]).toBe("Durham");
  });

  it("takes the server's tidied value for what was just submitted", () => {
    const submitted = setField(saved, "profile.companyNumber", "0123 4567");
    const next = setField(saved, "profile.companyNumber", "01234567");
    expect(rebaseDraft(submitted, submitted, next)).toEqual(next);
  });
});

describe("toProfileData", () => {
  it("feeds the completeness check from unsaved values", () => {
    const draft = setField(setField(saved, "logoUrl", "/l.png"), "branding.iconUrl", "/i.png");
    const keys = profileCompleteness(toProfileData(draft)).missing.map((m) => m.key);
    expect(keys).not.toContain("logo");
    expect(keys).not.toContain("icon");
    expect(keys).toContain("vatNumber");
  });
});

describe("input tidying", () => {
  it("formats colour codes and slugs as typed", () => {
    expect(normaliseColourInput(" abc123 ")).toBe("#ABC123");
    expect(normaliseColourInput("  ")).toBe("");
    expect(normaliseSlugInput("Tinas Travel!-2")).toBe("tinastravel-2");
  });
});

describe("settleUploads", () => {
  it("discards only what neither the saved profile nor the draft shows", () => {
    const next = setField(saved, "logoUrl", "/b");
    const draft = setField(next, "branding.iconUrl", "/c");
    expect(settleUploads(["/a", "/b", "/c"], next, draft)).toEqual({ discard: ["/a"], staged: ["/c"] });
  });

  it("discards everything unsaved when the draft is thrown away", () => {
    expect(settleUploads(["/a"], saved, saved)).toEqual({ discard: ["/a"], staged: [] });
  });
});

describe("colours", () => {
  it("shows the sign-up blue, or a stored value that is not a code, as not set", () => {
    for (const brandColor of ["#2563eb", "#2563EB", "blue", null]) {
      expect(toFormState(data({ brandColor })).brandColor, String(brandColor)).toBe("");
    }
    expect(toFormState(data({ brandColor: "#112233" })).brandColor).toBe("#112233");
    const branding = { ...toProfileData(saved).settings.branding, buttonColor: "red", textColor: "#12" };
    const form = toFormState(data({ settings: { ...toProfileData(saved).settings, branding } }));
    expect(form["branding.buttonColor"]).toBe("#DE7621");
    expect(form["branding.textColor"]).toBe("#1B2433");
  });

  it("does not write the main colour, or block the save, while it stays unset", () => {
    const stored = toFormState(data({ brandColor: "#2563eb" }));
    const draft = setField(stored, "profile.tagline", "Hello");
    const patch = buildPatch(stored, draft);
    expect(patch).toEqual({ settings: { profile: { tagline: "Hello" } } });
    expect(findSaveProblem(draft, patch)).toBeNull();
  });

  it("checks only the colours that changed", () => {
    const stored = { ...saved, "branding.textColor": "junk" };
    const draft = setField(stored, "profile.tagline", "Hello");
    expect(findSaveProblem(draft, buildPatch(stored, draft))).toBeNull();
  });
});

describe("buildPatch social links", () => {
  it("sends a typed handle as its https link", () => {
    const draft = setField(saved, "social.instagram", "@sunny");
    const patch = buildPatch(saved, draft);
    expect(patch).toEqual({ settings: { social: { instagram: "https://www.instagram.com/sunny" } } });
    expect(findSaveProblem(draft, patch)).toBeNull();
  });
});
